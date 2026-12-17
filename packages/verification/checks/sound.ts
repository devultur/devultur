import { settle, slot } from "../server";
import { activityCap } from "./activity-cap";
import type { Check, Context } from "./context";

async function read({ page }: Context) {
	await settle(page);
	return page.evaluate(() => {
		const video = document.querySelector("video")!;
		const { volume, muted, playbackRate } = window.player.getState()!;
		return {
			volume,
			muted,
			playbackRate,
			level: video.volume,
			silent: video.muted,
			speed: video.playbackRate,
			tag: video.closest("[data-slot=video-player]")?.tagName,
			changes: window.sound?.changes,
			requests: window.sound?.muted,
		};
	});
}
function matches(state: Awaited<ReturnType<typeof read>>, level: number, muted: boolean) {
	return (
		state.volume === level && Math.abs(state.level - level) < 0.00001 && state.silent === muted && state.muted === muted
	);
}
async function volume(context: Context) {
	const { open, page, verify } = context;
	await open();
	const refused = await page.evaluate(() => {
		window.player.setVolume(0.3);
		window.player.setMuted(true);
		try {
			window.player.setVolume(50);
		} catch {
			return true;
		}
		return false;
	});
	const initial = await read(context);
	verify("invalid volume", initial, refused && matches(initial, 0.3, true));
	await page.evaluate(() => {
		window.player.setVolume(0.0005);
		window.player.setVolume(0);
	});
	const zero = await read(context);
	verify("exact zero", zero, zero.level === 0 && zero.volume === 0);
	await open("soundStopNative");
	const native = await page.evaluate(() => {
		const video = document.querySelector("video")!;
		video.muted = false;
		video.dispatchEvent(new Event("volumechange"));
		return { muted: video.muted, proposals: window.sound.muted.slice() };
	});
	verify("immediate mute cancellation", native, native.muted && native.proposals.includes(false));
	await open("soundCancel");
	await page.evaluate(() => window.player.setVolume(0.5));
	const canceled = await read(context);
	verify("canceled volume", canceled, matches(canceled, 0.2, true) && !canceled.requests.length);
}
async function nested(context: Context) {
	const { open, page, verify } = context;
	await open("soundLimit");
	await page.locator(slot("")).press("ArrowDown");
	const cap = await read(context);
	verify("muted cap", cap, matches(cap, 0.2, true));
	await page.getByRole("slider", { name: "Volume", exact: true }).press("ArrowRight");
	const slider = await read(context);
	verify("echoed slider", slider, matches(slider, 0.05, false));
	await open("soundEcho");
	await page.evaluate(() => {
		window.player.setVolume(0);
		window.player.setMuted(false);
	});
	const echo = await read(context);
	verify("echoed unmute", echo, matches(echo, 0.2, false));
	await open("soundReaffirm");
	await page.evaluate(() => window.player.setVolume(1));
	const limit = await read(context);
	verify("app limit", limit, limit.volume === 0.2 && limit.level < 0.201);
	verify("app mute", limit, limit.muted && limit.silent);
}
async function delayed(context: Context) {
	const { open, page, verify } = context;
	await open("soundControlled");
	await page.evaluate(() => window.player.setVolume(0.2));
	await page.evaluate(() => {
		window.player.setVolume(0.4);
		window.sound.accept(0.2);
	});
	const first = await read(context);
	await page.evaluate(() => window.sound.accept(0.4));
	const state = await read(context);
	verify("latest accepted level", { first, state }, matches(first, 0.2, true) && matches(state, 0.4, false));
	await open("soundControlled");
	const response = await page.evaluate(() =>
		window.agent.act({ steps: [{ ref: "Video player", action: "setVolume", args: [0.4] }] }),
	);
	const deferred = await read(context);
	verify(
		"deferred agent",
		{ deferred, response },
		response.ok && matches(deferred, 0.4, false) && deferred.changes.at(-1) === "muted:agent",
	);
}
async function independent(context: Context) {
	const { open, page, verify } = context;
	await open("soundRate");
	await page.evaluate(async () => {
		const video = document.querySelector("video")!;
		const volume = new Promise((resolve) => video.addEventListener("volumechange", resolve, { once: true }));
		video.volume = 0.3;
		await volume;
		window.player.setVolume(0.4);
		const speed = new Promise((resolve) => video.addEventListener("ratechange", resolve, { once: true }));
		video.playbackRate = 1.5;
		await speed;
		window.sound.accept(0.4);
	});
	const state = await read(context);
	verify(
		"independent speed",
		state,
		matches(state, 0.4, false) &&
			state.speed === 1.5 &&
			state.playbackRate === 1.5 &&
			state.changes.filter((entry) => entry.startsWith("volume:")).length === 2,
	);
}
async function replace(context: Context) {
	const { page, verify, open } = context;
	for (const fixture of [
		"soundReplacement",
		"soundRootTag",
		"soundRoot",
		"soundNative",
		"soundSourceImmediate",
		"soundSource",
	] as const) {
		await open(fixture);
		await page.evaluate((mode) => {
			const original = document.querySelector("video")!;
			original.dataset.original = "yes";
			if (mode === "soundNative") {
				original.volume = 0.4;
				return;
			}
			window.player.setVolume(0.4);
			if (mode === "soundReplacement") window.sound.replace();
			if (mode === "soundReplacement" || mode === "soundSource") window.sound.accept(0.4);
		}, fixture);
		if (!fixture.startsWith("soundSource"))
			await page.locator("video:not([data-original])").waitFor({ state: "attached" });
		const state = await read(context);
		const shouldMute = fixture === "soundNative" || fixture === "soundRoot" || fixture.startsWith("soundSource");
		const level = fixture === "soundRoot" ? 0.2 : 0.4;
		verify(
			fixture,
			state,
			matches(state, level, shouldMute) &&
				state.requests.length === (shouldMute ? 0 : 1) &&
				(fixture !== "soundRootTag" || state.tag === "SECTION"),
		);
	}
}
async function detached(context: Context, replacesPlayer: boolean) {
	const { page, verify, open } = context;
	await open(replacesPlayer ? "soundDetachedRoot" : "soundDetachedContainer");
	const result = await page.evaluate((replace) => {
		const host = document.getElementById("app")!;
		const original = host.querySelector("video");
		if (replace) host.remove();
		try {
			window.player.setVolume(0.4);
			return { detached: !host.isConnected, replaced: original !== host.querySelector("video") };
		} finally {
			document.body.append(host);
		}
	}, replacesPlayer);
	const state = await read(context);
	verify("detached setup", result, result.detached && result.replaced === replacesPlayer);
	if (replacesPlayer) return verify("detached replacement", state, matches(state, 0.2, true) && !state.requests.length);
	verify(
		"detached live player",
		state,
		matches(state, 0.4, false) && state.requests.length === 1 && state.requests[0] === false,
	);
}

async function activityUnmute(context: Context) {
	const { open, page, verify } = context;
	for (const fixture of ["soundActivity", "soundActivityDefault"] as const) {
		await open(fixture);
		const hidden = await page.evaluate(() => {
			const video = document.querySelector("video")!;
			video.dataset.original = "yes";
			window.player.setVolume(0.4);
			return { hidden: video.getClientRects().length === 0, requests: window.sound.muted.length };
		});
		verify("silent while hidden", hidden, hidden.hidden && !hidden.requests);
		await page.evaluate(() => window.sound.reveal());
		await page.locator(slot("")).waitFor({ state: "visible" });
		const state = await read(context);
		const same = await page.locator("video[data-original]").count();
		verify(
			"activity unmute",
			{ fixture, state, same },
			same === 1 && matches(state, 0.4, false) && state.requests.length === 1 && state.requests[0] === false,
		);
	}
}
async function activityDeadline(context: Context) {
	const { open, page, verify } = context;
	for (const fixture of ["soundActivity", "soundActivityDefault"] as const) {
		await open(fixture);
		const elapsed = await page.evaluate(() => {
			const start = Date.now();
			Date.now = () => start;
			window.sound.callbackMs = 350;
			window.player.setVolume(0.4);
			const after = Date.now();
			Date.now = () => after + 750;
			window.sound.reveal();
			return Date.now() - start;
		});
		await page.locator(slot("")).waitFor({ state: "visible" });
		const state = await read(context);
		verify(
			"activity deadline",
			{ fixture, elapsed, state },
			elapsed === 1100 && matches(state, 0.4, true) && !state.requests.length,
		);
	}
}
async function restoreVolume(context: Context) {
	const { open, page, verify } = context;
	for (const fixture of ["soundActivityUnmuteZero", "soundActivityUnmuteDefault"] as const) {
		await open(fixture);
		await page.evaluate(() => window.player.setVolume(0));
		const button = page.getByRole("button", { name: "Unmute", exact: true });
		await button.click();
		await page.locator(slot("")).waitFor({ state: "hidden" });
		const before = await page.evaluate(() => window.sound.volumeRequests.length);
		await page.evaluate(() => window.sound.reveal());
		await page.locator(slot("")).waitFor({ state: "visible" });
		const state = await read(context);
		const requests = await page.evaluate(() => window.sound.volumeRequests);
		const label = await page.locator(slot("mute")).getAttribute("aria-label");
		const restored = requests[1];
		verify(
			"restore audible level",
			{ fixture, state, label, requests, before },
			before === 1 &&
				matches(state, 0.6, false) &&
				label === "Mute" &&
				requests.length === 2 &&
				restored?.level === 0.6 &&
				restored.reason === "press" &&
				state.changes[1] === `muted:${restored.source}`,
		);
	}
}
async function restoreAgent(context: Context) {
	const { open, page, verify } = context;
	await open("soundActivityUnmuteDefault");
	await page.evaluate(async () => {
		window.player.setVolume(0);
		const action = window.agent.act({ steps: [{ ref: "Video player", action: "setMuted", args: [false] }] });
		for (let frame = 0; frame < 30 && !window.sound.muted.length; frame++) await new Promise(requestAnimationFrame);
		window.sound.reveal();
		await action;
	});
	await page.locator(slot("")).waitFor({ state: "visible" });
	const state = await read(context);
	verify(
		"restore agent source",
		state,
		matches(state, 0.6, false) && state.changes[1] === "muted:agent" && state.changes[2] === "volume:agent",
	);
}
export const soundChecks: Record<string, Check> = {
	activityCap: { run: activityCap },
	restoreAgent: { run: restoreAgent },
	activityDeadline: { run: activityDeadline },
	restoreVolume: { run: restoreVolume },
	activityUnmute: { run: activityUnmute },
	detachedRoot: { run: (context) => detached(context, true) },
	detachedContainer: { run: (context) => detached(context, false) },
	volume: { run: volume },
	nestedVolume: { run: nested },
	delayedVolume: { run: delayed },
	independentRate: { run: independent },
	replaceVideo: { run: replace },
};
