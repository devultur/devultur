import { observe } from "../screen";
import { settle, slot } from "../server";
import type { Check, Context } from "./context";

declare global {
	interface Window {
		activeIntervals: Map<number, number>;
	}
}

async function shadowFullscreen({ page, open, verify }: Context) {
	await open("shadow");
	const button = page.locator(slot("fullscreen"));
	await button.click();
	await page.waitForFunction(() => !!document.fullscreenElement);
	await page
		.getByRole("button", { name: "Exit fullscreen", exact: true })
		.waitFor({ timeout: 1800 })
		.catch(() => {});
	await settle(page);
	const entered = await button.getAttribute("aria-label");
	verify("shadow fullscreen", entered, entered === "Exit fullscreen");
	await button.click();
	// The document can leave fullscreen before fullscreenchange has reached the player.
	await page.waitForFunction(() => !document.fullscreenElement, null, { timeout: 1800 }).catch(() => {});
	const initialLabel = await button.getAttribute("aria-label");
	await page
		.getByRole("button", { name: "Fullscreen", exact: true })
		.waitFor({ timeout: 1800 })
		.catch(() => {});
	const left = await button.evaluate((element) => ({
		label: element.getAttribute("aria-label"),
		document: !!document.fullscreenElement,
		shadow: !!(element.getRootNode() as ShadowRoot).fullscreenElement,
		player: window.player.getState()?.fullscreen,
	}));
	verify(
		"shadow exit",
		{ initialLabel, ...left },
		left.label === "Fullscreen" && !left.document && !left.shadow && left.player === false,
	);
}

async function framedPanel({ open, page, verify }: Context) {
	await open("frameTranscript");
	const overflow = await page
		.frameLocator("iframe")
		.locator("[data-dvltr-transcript]")
		.evaluate((element) => getComputedStyle(element).overflowY);
	verify("panel document", overflow, overflow === "auto");
	await page.waitForTimeout(800);
	const observed = await observe(page, "frameTranscript", "panel-scroll");
	verify("framed panel scroll", observed.values, observed.status === "pass");
}

async function detachFrame({ open, page, verify }: Context) {
	await page.addInitScript(() => {
		if (window.top !== window) return;
		const active = new Map<number, number>();
		window.activeIntervals = active;
		const start = window.setInterval.bind(window);
		const stop = window.clearInterval.bind(window);
		window.setInterval = ((handler: TimerHandler, delay?: number, ...args: unknown[]) => {
			const id = start(handler, delay, ...args);
			if (document.querySelector("iframe") && (delay === 500 || delay === 30000)) active.set(id, delay);
			return id;
		}) as typeof window.setInterval;
		window.clearInterval = (id) => {
			if (typeof id === "number") active.delete(id);
			stop(id);
		};
	});
	await open("frameClock");
	const timers = () => page.evaluate(() => Array.from(window.activeIntervals.values()));
	const before = await timers();
	verify("timers started", before, before.includes(500) && before.includes(30000));
	await page.locator("iframe").evaluate((element) => element.remove());
	await page.waitForTimeout(750);
	const after = await timers();
	verify("frame reach cleanup", after, !after.includes(500));
	verify("frame metrics cleanup", after, !after.includes(30000));
}
async function cache({ open, page, verify }: Context) {
	for (const phase of ["startup", "rebuffer"] as const) {
		await open("frameClock");
		const values = await page.evaluate(async (phase) => {
			const target = document.querySelector("iframe")!;
			const video = target.contentDocument!.querySelector("video")!;
			const view = target.contentWindow!;
			const sent: Promise<string>[] = [];
			navigator.sendBeacon = (_, body) => {
				sent.push((body as Blob).text());
				return true;
			};
			let time = 0;
			Date.now = () => time;
			Object.defineProperties(video, { paused: { value: false }, readyState: { value: 2 } });
			video.dispatchEvent(new Event("play"));
			if (phase === "rebuffer") video.dispatchEvent(new Event("playing"));
			video.dispatchEvent(new Event("waiting"));
			time = 100;
			view.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
			time += 60000;
			view.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
			time += 200;
			video.dispatchEvent(new Event("playing"));
			view.dispatchEvent(new PageTransitionEvent("pagehide"));
			return (await Promise.all(sent)).map((text) => JSON.parse(text) as Record<string, number>);
		}, phase);
		const duration = values.reduce((sum, beacon) => sum + Number(beacon[`${phase}Ms`]), 0);
		verify(phase, { duration, values }, duration === 300);
	}
}
export const lifecycleChecks: Record<string, Check> = {
	shadowFullscreen: { run: shadowFullscreen },
	framedPanel: { run: framedPanel },
	detachFrame: { run: detachFrame },
	cache: { run: cache },
};
