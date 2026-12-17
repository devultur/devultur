import type { Page } from "playwright";
import { near } from "./checks/context";
import { focusOf } from "./checks/focus";
import { aboveSeek } from "./checks/player";
import { measure } from "./checks/reach";
import type { Fixture } from "./fixtures";
import { fixtureScope, settle, slot } from "./server";
import { actions, type Reply, type Request } from "./session";
import { newId } from "./workspace";

const parts = ["root", "video", "controls", "big-play", "caption", "seek", "play", "mute", "volume", "fullscreen"];
const part = (page: ReturnType<typeof fixtureScope>, name: string) =>
	page.locator(slot(name === "root" ? "" : name)).first();
async function snapshot(page: Page, fixture: Fixture) {
	const tree = await page.ariaSnapshotJSON({ mode: "ai", boxes: true });
	const slots = await fixtureScope(page, fixture)
		.locator("[data-slot^=video-player]")
		.evaluateAll((elements) => elements.map((element) => element.getAttribute("data-slot")!));
	return {
		tree,
		parts: parts.filter((name) => slots.includes(name === "root" ? "video-player" : `video-player-${name}`)),
		viewport: page.viewportSize(),
	};
}
// Playback advances the time label and seek thumb between otherwise identical snapshots.
function screenKey(screen: Awaited<ReturnType<typeof snapshot>>) {
	return JSON.stringify(screen, (key, value) => {
		if (key === "text" && typeof value === "string" && /^\d+:\d+ \/ \d+:\d+$/.test(value)) return;
		if (value?.role === "slider" && value.name === "Seek")
			return { ref: value.ref, role: value.role, name: value.name };
		return value;
	});
}
function numberOf(value?: string) {
	if (!value?.trim() || !Number.isFinite(Number(value))) throw Error("Expected a number");
	return Number(value);
}
async function drive(page: Page, fixture: Fixture, request: Request, screen: Awaited<ReturnType<typeof snapshot>>) {
	const { action, ref, name, value } = request;
	if (!action || !actions.includes(action)) throw Error("Unknown action");
	if (action === "press" && value) return page.keyboard.press(value);
	if (action === "resize") {
		const size = /^(\d+)x(\d+)$/.exec(value ?? "");
		if (!size) throw Error("Expected WIDTHxHEIGHT");
		return page.setViewportSize({ width: Number(size[1]), height: Number(size[2]) });
	}
	if (action === "play") return page.evaluate(() => window.player.play());
	if (action === "pause") return page.evaluate(() => window.player.pause());
	if (action === "seek") return page.evaluate((seconds) => window.player.seek(seconds), numberOf(value));
	if (action === "volume") return page.evaluate((volume) => window.player.setVolume(volume), numberOf(value));
	if (action === "caption")
		return page.evaluate((locale) => window.player.setCaption(locale), value === "off" ? null : (value ?? "es"));
	if (!ref) throw Error("Expected --ref");
	const isPart = screen.parts.includes(ref);
	if (!isPart && !JSON.stringify(screen.tree).includes(`"ref":"${ref}"`)) throw Error("Unknown reference");
	const target = isPart ? part(fixtureScope(page, fixture), ref) : page.getByRef(ref);
	if (action === "click") return target.click();
	if (action === "tap") return target.tap();
	if (!name || value === undefined) throw Error("Expected --name and --value");
	if (action === "style")
		return target.evaluate(
			(element, [key, value]) => (element as HTMLElement).style.setProperty(key, value),
			[name, value],
		);
	if (action === "attribute" && /^(aria-|data-|id$|class$|hidden$|tabindex$)/.test(name))
		return target.evaluate((element, [key, value]) => element.setAttribute(key, value), [name, value]);
	throw Error("Unsupported action or attribute");
}
export function control(page: Page, fixture: Fixture) {
	let current: Awaited<ReturnType<typeof snapshot>> | undefined;
	let revision = "";
	return async (input: Request): Promise<Reply> => {
		if (input.command === "snapshot") {
			current = await snapshot(page, fixture);
			revision = newId();
			return { status: "pass", revision, ...current };
		}
		if (!current || revision !== input.revision || screenKey(current) !== screenKey(await snapshot(page, fixture)))
			return { status: "blocked", reason: "staleScreen" };
		const screen = current;
		current = undefined;
		await drive(page, fixture, input, screen);
		await settle(page);
		return { status: "pass", action: input.action, ref: input.ref };
	};
}
export async function observe(page: Page, fixture: Fixture, expect?: string): Promise<Reply> {
	const result = (values: unknown, isValid: boolean): Reply => ({ status: isValid ? "pass" : "fail", expect, values });
	if (expect === "above-seek") {
		const scope = fixtureScope(page, fixture);
		if (!(await part(scope, "big-play").isVisible()) || !(await part(scope, "seek").isVisible()))
			return result({ visible: false }, false);
		const position = await aboveSeek(scope);
		return result(position, position.hit && position.clear);
	}
	if (expect === "focus") {
		const focus = await focusOf(page);
		return result(focus, focus.active === "video-player" && !focus.videoFocus && !focus.ring);
	}
	if (expect === "reach") {
		const reach = await measure(page, fixture);
		return result(reach, near(reach.written, reach.expected));
	}
	if (expect === "panel-scroll") {
		const scroll = await fixtureScope(page, fixture)
			.locator("[data-dvltr-transcript]")
			.evaluate((element) => ({ panel: element.scrollTop, page: scrollY }));
		return result(scroll, scroll.panel > 0 && !scroll.page);
	}
	const state = await page.evaluate(() => {
		const player = window.player.getState()!;
		return { playing: player.playing, idle: player.idle, time: player.currentTime, caption: player.caption };
	});
	if (expect === "caption") return result(state, await part(fixtureScope(page, fixture), "caption").isVisible());
	if (expect === "idle") return result(state, state.idle);
	if (expect === "playing" || expect === "paused") return result(state, state.playing === (expect === "playing"));
	throw Error("Unknown expectation");
}
