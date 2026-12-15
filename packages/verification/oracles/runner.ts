import type { RunnerTestCase, RunnerTestSuite } from "vitest";
import { VitestTestRunner } from "vitest/runners";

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
	override async onBeforeRunSuite(suite: RunnerTestSuite) {
		await super.onBeforeRunSuite(suite);
		for (const [name, hooks] of Object.entries(VitestTestRunner.getSuiteHooks(suite))) {
			guardHooks(hooks, name);
		}
	}

	override onBeforeTryTask(test: RunnerTestCase) {
		super.onBeforeTryTask(test);
		const task = test as RunnerTestCase & { onFinished?: object[]; onFailed?: object[] };
		task.onFinished = finalizers("onTestFinished", task.onFinished);
		task.onFailed = finalizers("onTestFailed", task.onFailed);
	}
}
