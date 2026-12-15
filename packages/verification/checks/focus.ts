import { settle, slot } from "../server";
import { box, type Check, type Context } from "./context";

const position = { x: 200, y: 80 };
export function focusOf(page: Context["page"]) {
	return page.evaluate(() => {
		const focused = document.activeElement!;
		const active = focused instanceof HTMLIFrameElement ? focused.contentDocument!.activeElement! : focused;
		return {
			active: active.getAttribute("data-slot"),
			tag: active.tagName,
			ring: active.matches(":focus-visible"),
			outline: active.ownerDocument.defaultView!.getComputedStyle(active).outlineStyle,
			presses: window.presses,
			videoFocus: window.videoFocus,
			muted: window.player.getState()?.muted,
		};
	});
}
async function focus({ open, page, verify, engine }: Context) {
	for (const fixture of ["default", "wrapped"] as const) {
		await open(fixture, 752);
		if (fixture === "wrapped") {
			await page.evaluate(() =>
				document.body.append(Object.assign(document.createElement("p"), { textContent: "Page text" })),
			);
			await page.locator("p").click();
		}
		await page.locator("video").click({ position });
		const pressed = await focusOf(page);
		verify(
			"press",
			pressed,
			pressed.active === "video-player" &&
				!pressed.ring &&
				pressed.outline === "none" &&
				pressed.presses > 0 &&
				pressed.videoFocus === 0,
		);
		await page.keyboard.press("m");
		const key = await focusOf(page);
		verify("mute", key, key.active === "video-player" && (engine === "webkit" || !key.ring) && !!key.muted);
		await page.keyboard.press("Tab");
		const tab = await focusOf(page);
		verify(
			"tab",
			tab,
			tab.ring &&
				tab.active !== "video-player" &&
				tab.active !== "video-player-big-play" &&
				tab.tag !== "VIDEO" &&
				tab.videoFocus === 0,
		);
	}
	await open();
	const big = await box(page, "big-play");
	await page.mouse.move(big.x + 32, big.y + 32);
	await page.mouse.down();
	await page.mouse.move(8, 580);
	await page.mouse.up();
	await page.keyboard.press("m");
	const released = await focusOf(page);
	verify("release off", released, released.active !== "video-player-big-play");
}
async function idle({ open, page, engine, verify }: Context) {
	await open();
	const video = page.locator("video");
	if (engine === "chromium") await video.tap({ position });
	else await video.click({ position });
	await page.waitForFunction(() => window.player.getState()?.playing);
	await page.keyboard.press("m");
	await page.keyboard.press("m");
	const pressed = await focusOf(page);
	verify(
		"playback press",
		pressed,
		pressed.videoFocus === 0 && pressed.active === "video-player" && (engine === "webkit" || !pressed.ring),
	);
	await page.waitForFunction(() => window.player.getState()?.idle);
	await page
		.waitForFunction(
			() => getComputedStyle(document.querySelector("[data-slot=video-player-controls]")!).opacity === "0",
			null,
			{ timeout: 1500 },
		)
		.catch(() => {});
	const hidden = await page.locator(slot("controls")).evaluate((element) => ({
		opacity: getComputedStyle(element).opacity,
		pointer: getComputedStyle(element).pointerEvents,
	}));
	verify("hide", hidden, hidden.opacity === "0" && hidden.pointer === "none");
	await open("noClickPause");
	await page.evaluate(() => window.player.play());
	await page.waitForFunction(() => window.player.getState()?.idle);
	if (engine === "chromium") await video.tap({ position });
	else await video.click({ position });
	await settle(page);
	const state = await page.evaluate(() => ({
		idle: window.player.getState()?.idle,
		playing: window.player.getState()?.playing,
	}));
	verify("wake", state, !state.idle && !!state.playing);
}
export const focusChecks: Record<string, Check> = {
	focus: { run: focus },
	idle: { run: idle, media: true, touch: true },
};
