import { writeFileSync } from "node:fs";
import { setImmediate } from "node:timers/promises";
import type { RunnerTestCase, RunnerTestSuite } from "vitest";
import { VitestTestRunner } from "vitest/runners";
import { diagnostic } from "./diagnostic";

// Vitest 4.1 flattens a thrown AggregateError into its members. With no members
// even a rejected cleanup can disappear behind the expected property failure.
// Keep the rejection as a single error, including the original cause.
function guardCallback<T extends object>(callback: T, name: string): T {
	return new Proxy(callback, {
		async apply(target, receiver, args) {
			try {
				const result = await Reflect.apply(target as (...args: unknown[]) => unknown, receiver, args);
				return typeof result === "function" ? guardCallback(result, `${name} cleanup`) : result;
			} catch (error) {
				if (error instanceof AggregateError || Array.isArray(error)) {
					throw new Error(`${name} failed`, { cause: error });
				}
				throw error;
			}
		},
	});
}

function guardHooks(hooks: object[], name: string) {
	for (const [index, hook] of hooks.entries()) hooks[index] = guardCallback(hook, name);
}

// Finalizers can be registered from afterEach or a returned cleanup, even
// after onTaskFinished. Wrap them when Vitest adds them to the task.
function finalizers(name: string, hooks: object[] = []) {
	guardHooks(hooks, name);
	return new Proxy(hooks, {
		set(target, key, value) {
			return Reflect.set(target, key, typeof value === "function" ? guardCallback(value, name) : value);
		},
	});
}

export default class OracleRunner extends VitestTestRunner {
	private readonly cleanupIssues: string[] = [];

	// The isolated worker tears down its fixtures after the test report is emitted.
	override onCleanupWorkerContext(cleanup: () => unknown) {
		super.onCleanupWorkerContext(async () => {
			const recordFailure = (error: unknown) => {
				const index = this.cleanupIssues.push("Vitest worker cleanup failed") - 1;
				this.cleanupIssues[index] += `. ${diagnostic(error)}`;
			};
			process.on("unhandledRejection", recordFailure);
			// Observe exceptions in cleanup callbacks without changing Node's error handling.
			process.on("uncaughtExceptionMonitor", recordFailure);
			try {
				await cleanup();
			} catch (error) {
				recordFailure(error);
				throw error;
			} finally {
				// Node emits unhandledRejection at the end of the turn, after the
				// cleanup promise itself may already have settled.
				await setImmediate();
				process.off("uncaughtExceptionMonitor", recordFailure);
				process.off("unhandledRejection", recordFailure);
				writeFileSync(process.env.MEDIA_CLEANUP!, JSON.stringify(this.cleanupIssues));
			}
		});
	}

	override async onBeforeRunSuite(suite: RunnerTestSuite) {
		await super.onBeforeRunSuite(suite);
		const registered = VitestTestRunner.getSuiteHooks(suite);
		for (const [name, hooks] of Object.entries(registered)) {
			guardHooks(hooks, name);
		}
		// File fixture teardown runs inside aroundAll. Read the suite's own
		// verdict before Vitest folds child failures into it and loses the distinction.
		registered.aroundAll.push(async (run) => {
			await run();
			if (suite.result?.state === "fail" && !suite.result.errors?.length)
				this.cleanupIssues.push(`Vitest file or suite cleanup failed without error details in ${suite.name}`);
		});
	}

	override onBeforeTryTask(test: RunnerTestCase) {
		super.onBeforeTryTask(test);
		const task = test as RunnerTestCase & { onFinished?: object[]; onFailed?: object[] };
		task.onFinished = finalizers("onTestFinished", task.onFinished);
		task.onFailed = finalizers("onTestFailed", task.onFailed);
	}
}
