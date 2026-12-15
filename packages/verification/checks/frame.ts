import { control, observe } from "../screen";
import { settle, slot } from "../server";
import type { Context } from "./context";

export async function frameSession({ open, engine, page, verify }: Context) {
	await open("frame");
	const screen = control(page, "frame");
	const snapshot = await screen({ command: "snapshot", engine });
	const { parts, revision } = snapshot;
	verify(
		"frame parts",
		parts,
		Array.isArray(parts) && parts.includes("big-play") && parts.includes("controls") && typeof revision === "string",
	);
	const position = await observe(page, "frame", "above-seek");
	verify("frame hit", position.values, position.status === "pass");
	const request = {
		command: "drive",
		engine,
		revision: String(revision),
		action: "style",
		ref: "controls",
		name: "margin-bottom",
		value: "24px",
	};
	const applied = await screen(request);
	const stale = await screen(request);
	const reach = await observe(page, "frame", "reach");
	const margin = await page
		.frameLocator("iframe")
		.locator(slot("controls"))
		.evaluate((element) => getComputedStyle(element).marginBottom);
	verify(
		"frame revision",
		{ margin, applied, stale, reach },
		margin === "24px" && applied.status === "pass" && stale.reason === "staleScreen" && reach.status === "pass",
	);
	await page
		.frameLocator("iframe")
		.locator("video")
		.click({ position: { x: 90, y: 60 } });
	const focused = await observe(page, "frame", "focus");
	verify("frame focus", focused.values, focused.status === "pass");
}

export async function frameKeys({ open, page, verify }: Context) {
	await open("frame");
	const frame = page.frameLocator("iframe");
	await frame.locator(slot("mute")).focus();
	await page.keyboard.press("Space");
	await settle(page);
	const state = await frame.locator("video").evaluate((video: HTMLVideoElement) => ({
		muted: video.muted,
		paused: video.paused,
		started: video.parentElement?.hasAttribute("data-started"),
	}));
	verify("Space only mutes", state, state.paused && state.muted && !state.started);
}

export async function frameFullscreen({ open, page, verify }: Context) {
	await open("frame");
	const frame = page.frameLocator("iframe");
	const button = frame.locator(slot("fullscreen"));
	const state = () =>
		frame.locator(slot("")).evaluate((root) => ({
			element: document.fullscreenElement?.getAttribute("data-slot") ?? null,
			flag: root.hasAttribute("data-fullscreen"),
			label: root.querySelector("[data-slot=video-player-fullscreen]")?.getAttribute("aria-label"),
		}));
	const supported = await button.evaluate(
		() => document.fullscreenEnabled && typeof document.body.requestFullscreen === "function",
	);
	if (!supported) throw Error("Iframe fullscreen unavailable on this engine");
	await button.click();
	await page.waitForFunction(() => !!document.querySelector("iframe")?.contentDocument?.fullscreenElement);
	await settle(page);
	const entered = await state();
	verify(
		"frame entered fullscreen",
		entered,
		entered.element === "video-player" && entered.flag && entered.label === "Exit fullscreen",
	);
	await button.click();
	await page
		.waitForFunction(() => !document.querySelector("iframe")?.contentDocument?.fullscreenElement, null, {
			timeout: 1800,
		})
		.catch(() => {});
	await settle(page);
	const left = await state();
	verify("frame left fullscreen", left, !left.element && !left.flag && left.label === "Fullscreen");
}

export async function frameMetrics({ open, page, verify }: Context) {
	await open("frameMetrics");
	const counts = await page.evaluate(async () => {
		const beacons: string[] = [];
		Object.defineProperty(navigator, "sendBeacon", {
			configurable: true,
			value(url: string) {
				beacons.push(url);
				return true;
			},
		});
		await window.player.play();
		const child = document.querySelector("iframe")!.contentWindow!;
		window.dispatchEvent(new Event("pagehide"));
		const outer = beacons.length;
		child.dispatchEvent(new Event("pagehide"));
		window.player.pause();
		return { outer, inner: beacons.length, paths: beacons.map((url) => new URL(url).pathname) };
	});
	verify(
		"frame beacon",
		counts,
		counts.outer === 0 && counts.inner === 1 && counts.paths[0] === "/v1/metrics/playback",
	);
}
