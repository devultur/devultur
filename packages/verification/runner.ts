import type { Browser } from "playwright";
import { captionChecks } from "./checks/captions";
import type { Check } from "./checks/context";
import { cropperChecks } from "./checks/cropper";
import { focusChecks } from "./checks/focus";
import { frameFullscreen, frameKeys, frameMetrics, frameSession } from "./checks/frame";
import { integrations } from "./checks/integration";
import { lifecycleChecks } from "./checks/lifecycle";
import { movementChecks } from "./checks/movement";
import { playerChecks } from "./checks/player";
import { reachChecks } from "./checks/reach";
import { immediateSeek, stoppedSeek } from "./checks/seek";
import { seekLifecycle, seekOwner } from "./checks/seek-owner";
import { soundChecks } from "./checks/sound";
import { stepBatch } from "./checks/step-batch";
import { stepOrder } from "./checks/step-order";
import { localeFocus } from "./checks/track-keys";
import {
	cachedFocus,
	keyedFocus,
	manualScroll,
	reconnectedFocus,
	reusedFocus,
	trackReplacement,
} from "./checks/track-replacement";
import { linkedTracks, replacedPlayer, shorterTrack, trackLifecycle } from "./checks/tracks";
import { uploads } from "./checks/uploads";
import { cleanup } from "./cleanup";
import type { Mutation } from "./mutation";
import { isSourceFree, openFixture, playbackGap, serve, startBrowser } from "./server";
import { type Engine, message, type Profile, type Result } from "./workspace";
export const checks: Record<string, Check> = {
	seekLifecycle: { run: seekLifecycle, media: true },
	seekOwner: { run: seekOwner, media: true, touch: true },
	immediateSeek: { run: immediateSeek, media: true, touch: true },
	stoppedSeek: { run: stoppedSeek, media: true },
	linkedTracks: { run: linkedTracks, media: true },
	replacedPlayer: { run: replacedPlayer, media: true },
	trackLifecycle: { run: trackLifecycle, media: true },
	shorterTrack: { run: shorterTrack, media: true },
	trackReplacement: { run: trackReplacement, media: true },
	reconnectedFocus: { run: reconnectedFocus, media: true },
	cachedFocus: { run: cachedFocus, media: true },
	keyedFocus: { run: keyedFocus, media: true },
	reusedFocus: { run: reusedFocus, media: true },
	localeFocus: { run: localeFocus, media: true },
	manualScroll: { run: manualScroll },
	stepBatch: { run: stepBatch },
	stepBox: { run: (context) => stepOrder(context, "stepBox") },
	stepFrame: { run: (context) => stepOrder(context, "stepFrame") },
	uploads: { run: uploads },
	...cropperChecks,
	...captionChecks,
	...reachChecks,
	...soundChecks,
	...lifecycleChecks,
	...movementChecks,
	...playerChecks,
	...focusChecks,
	frameSession: { run: frameSession, withoutPolling: true },
	frameKeys: { run: frameKeys, media: true },
	frameFullscreen: { run: frameFullscreen },
	frameMetrics: { run: frameMetrics, media: true },
	...integrations,
};
class Assertion extends Error {}
type Job = { feature: string; check: string; engine: Engine; profile: Profile };
async function execute(browser: Browser, job: Job, issues: Result[]): Promise<Result> {
	const { feature, check, engine, profile } = job;
	const definition = checks[check]!;
	const base = { feature, check, engine };
	if (definition.media && (await isSourceFree(engine))) return { ...base, status: "blocked", reason: playbackGap };
	const context = await browser.newContext({
		hasTouch: definition.touch && engine === "chromium",
		reducedMotion: "reduce",
	});
	const values: unknown[] = [];
	const errors: string[] = [];
	try {
		const page = await context.newPage();
		page.setDefaultTimeout(7000);
		// Keep the periodic fallback from repairing an omitted event listener during a slow run.
		if (definition.withoutPolling)
			await page.addInitScript(() => {
				const interval = window.setInterval.bind(window);
				window.setInterval = ((handler: TimerHandler, delay?: number, ...args: unknown[]) =>
					delay === 500 ? 0 : interval(handler, delay, ...args)) as typeof window.setInterval;
			});

		page.on("pageerror", (error) => errors.push(message(error)));
		page.on("console", (entry) => {
			if (entry.type() === "warning" && entry.text().includes("[ui-sdk]")) errors.push(entry.text());
		});
		const verify = (name: string, details: unknown, isValid: boolean) => {
			values.push({ name, details });
			if (!isValid) throw new Assertion(name);
		};
		await definition.run({
			page,
			engine,
			profile,
			verify,
			open: (fixture = "default", width = 640) => openFixture(page, fixture, width, !!definition.media),
		});
		if (errors.length) return { ...base, status: "fail", reason: errors.join(", "), values };
		if (!values.length) throw Error("No observations");
		return { ...base, status: "pass", values };
	} catch (error) {
		if (errors.length) return { ...base, status: "fail", reason: errors.join(", "), values };
		if (error instanceof Assertion)
			return { ...base, status: "fail", values, reason: error.message, assertion: error.message };
		return { ...base, status: "blocked", values, reason: message(error) };
	} finally {
		await cleanup(engine, "context", () => context.close(), issues);
	}
}
export async function runBrowser(
	jobs: Job[],
	mutation?: Mutation,
	onJob?: (job: Job | undefined, completed: Result[], issues: Result[]) => void,
): Promise<Result[]> {
	const results: Result[] = [];
	if (!jobs.length) return results;
	const issues: Result[] = [];
	const engine = jobs[0]!.engine;
	const server = await serve(mutation);
	try {
		const browser = await startBrowser(engine);
		try {
			for (const job of jobs) {
				onJob?.(job, results, issues);
				results.push(await execute(browser, job, issues));
			}
		} finally {
			onJob?.(undefined, results, issues);
			await cleanup(engine, "browser", () => browser.close(), issues);
		}
		if (mutation && !server.isApplied()) throw Error(`${mutation.id} was not loaded`);
	} catch (error) {
		if (mutation) results.length = 0;
		for (const job of jobs.slice(results.length)) results.push({ ...job, status: "blocked", reason: message(error) });
	} finally {
		await cleanup(engine, "server", () => server.close(), issues);
	}
	return [...results, ...issues];
}
