import { inflateSync } from "node:zlib";
import type { Page } from "playwright";
import type { Fixture } from "../fixtures";
import { settle, slot } from "../server";
import { box, type Check, type Context, near, showCaption } from "./context";

async function wrappers({ page, open, verify }: Context) {
	const cases: [Fixture, number][] = [
		["wrapped", 312],
		["wrappedFull", 312],
		["wrappedFull", 366],
		["wrappedTitle", 312],
		["wrapCaption", 640],
		["captionLast", 640],
		["stacked", 640],
		["split", 312],
		["split", 352],
		["floating", 640],
		["insetTitle", 390],
	];
	for (const [fixture, width] of cases) {
		await open(fixture, width);
		await showCaption(page);
		const root = await box(page, ""),
			seek = await box(page, "seek"),
			caption = await box(page, "caption");
		const style = await page.locator(slot("caption")).evaluate((element) => ({
			padding: Number.parseFloat(getComputedStyle(element).paddingTop),
			position: getComputedStyle(element).position,
			margin: getComputedStyle(element).marginBottom,
		}));
		const isWrapped = fixture.startsWith("wrap");
		verify(
			"cue position",
			{ fixture, width, root, seek, caption, style },
			caption.top + style.padding >= root.top - 0.5 &&
				caption.bottom <= seek.top + 0.5 &&
				(style.position === "absolute") !== isWrapped,
		);
		if (fixture.startsWith("wrapped")) verify("in flow", style, style.margin === "0px");
		if (fixture === "split") {
			const row = await box(page, "controls");
			const hit = await page.locator(slot("seek")).evaluate((element) => {
				const rect = element.getBoundingClientRect();
				return document
					.elementFromPoint(rect.x + 0.75 * rect.width, rect.y + rect.height / 2)
					?.closest("[data-slot]")
					?.getAttribute("data-slot");
			});
			verify("short stack", { row, hit }, row.bottom < root.y + root.height / 2 && !!hit?.startsWith("slider"));
		}
	}
}
async function cues({ page, open, verify }: Context) {
	await open();
	await page.getByRole("button", { name: "Captions: Off" }).click();
	await page.getByRole("menuitemradio", { name: "Español" }).click();
	const caption = page.locator(slot("caption"));
	await caption.waitFor();
	const text = await caption.textContent();
	verify("plain text", { text }, text === "Hola mundo" && (await caption.locator("b").count()) === 0);
	for (const [fixture, width] of [
		["double", 288],
		["double", 320],
		["long", 328],
		["long", 800],
		["double", 390],
		["double", 800],
		["default", 360],
	] as const) {
		await open(fixture, width);
		await page.evaluate(() => {
			document.body.style.height = "2000px";
			scrollTo(0, 12);
		});
		const before = await box(page, "");
		await showCaption(page);
		const root = await box(page, ""),
			cue = await box(page, "caption"),
			seek = await box(page, "seek");
		const z = await caption.evaluate((element) => getComputedStyle(element).zIndex);
		const fits = cue.height + 16 <= seek.top - root.top;
		// With safe end, overflowing cues can use the top inset. WebKit places them at the player edge.
		const startsAtTop = cue.top >= root.top - 0.5 && cue.top <= root.top + 8.5;
		verify(
			"long cue",
			{ fixture, width, before, root, cue, seek, z },
			near(before.height, root.height, 0.5) &&
				near(root.height, (width * 9) / 16) &&
				cue.top >= root.top - 0.5 &&
				cue.bottom <= root.bottom + 0.5 &&
				near(cue.x + cue.width / 2, root.x + root.width / 2, 1) &&
				(fits ? cue.bottom <= seek.top + 0.5 : startsAtTop && z === "auto"),
		);
		await page.evaluate(() => window.player.seek(11));
		await caption.waitFor({ state: "detached" });
		const scroll = await page.evaluate(() => scrollY);
		verify("no jump", { scroll }, scroll === 12 && near((await box(page, "")).height, before.height, 0.5));
	}
}
async function captionIdle({ page, open, verify }: Context) {
	for (const fixture of ["default", "captionLast", "wrapped"] as const) {
		await open(fixture);
		await showCaption(page);
		const root = await box(page, "");
		const gap = async () => root.bottom - (await box(page, "caption")).bottom;
		const shown = await gap();
		await page.mouse.move(100, 80);
		await page.evaluate(() => window.player.play());
		await page.mouse.move(5, 5);
		await page.waitForFunction(() => window.player.getState()?.idle);
		await settle(page);
		const idle = await gap();
		verify(
			"idle gap",
			{ fixture, shown, idle },
			fixture === "wrapped" ? near(idle, shown, 0.5) : near(shown, 80, 0.5) && near(idle, 24, 0.5),
		);
		await page.evaluate(() => window.player.pause());
		await settle(page);
		const paused = await gap();
		verify("paused", { paused, shown }, near(paused, shown, 0.5));
	}
}
async function seekTap({ page, open, verify, engine }: Context) {
	for (const width of [312, 352]) {
		await open("split", width);
		const seek = await box(page, "seek");
		const x = seek.x + 0.75 * seek.width,
			y = seek.y + seek.height / 2;
		if (engine === "chromium") await page.touchscreen.tap(x, y);
		else await page.mouse.click(x, y);
		await settle(page);
		const times = await page.evaluate(() => {
			const video = document.querySelector("video")!;
			return { duration: video.duration, video: video.currentTime, controller: window.player.getState()!.currentTime };
		});
		const expected = times.duration * 0.75;
		// The slider has a one-second step. Each signal must be within half a step.
		verify(
			"seek",
			{ width, expected, ...times },
			times.duration > 0 && near(times.video, expected, 0.5) && near(times.controller, expected, 0.5),
		);
	}
}
// A 1x1 PNG has one scanline and no preceding pixel for the filter to subtract.
async function pixel(page: Page, x: number, y: number) {
	const png = await page.screenshot({ clip: { x, y, width: 1, height: 1 } });
	const data = [];
	for (let offset = 8; offset < png.length; ) {
		const length = png.readUInt32BE(offset);
		if (png.toString("ascii", offset + 4, offset + 8) === "IDAT")
			data.push(png.subarray(offset + 8, offset + 8 + length));
		offset += length + 12;
	}
	return [...inflateSync(Buffer.concat(data)).subarray(1, 4)];
}
async function storyboard({ page, open, verify }: Context) {
	for (const name of ["big-play", "caption"]) {
		await open("storyboard", name === "caption" ? 800 : 560);
		if (name === "caption") {
			await showCaption(page);
			await page.evaluate(() => window.player.play());
		}
		await page.locator(slot("seek")).hover();
		await page.locator(slot("seek-preview")).waitFor();
		await page.evaluate(async () => {
			const sprite = new Image();
			sprite.src = "/sprite.png";
			await sprite.decode();
		});
		const preview = await box(page, "seek-preview"),
			behind = await box(page, name);
		const top = Math.max(behind.top, preview.top),
			bottom = Math.min(behind.bottom, preview.top + 90);
		verify("overlap", { name, preview, behind }, bottom > top + 1);
		const rgb = await pixel(page, Math.round(preview.x + preview.width / 2), Math.round((top + bottom) / 2));
		verify("orange sprite", { name, rgb }, rgb[0] > 150 && rgb[1] > 80 && rgb[2] < 90);
	}
}
async function nestedPreview({ page, open, verify }: Context) {
	await open();
	const layers = await page.evaluate(() => {
		const root = document.querySelector("[data-slot=video-player]")!;
		const preview = document.createElement("div");
		preview.dataset.slot = "video-player-seek-preview";
		root.append(preview);
		const own = getComputedStyle(preview).zIndex;
		const inner = document.createElement("div");
		inner.dataset.slot = "video-player";
		inner.dataset.started = "";
		preview.dataset.started = "";
		root.append(inner);
		inner.append(preview);
		return { own, nested: getComputedStyle(preview).zIndex };
	});
	verify("own start", layers, layers.own === "2" && layers.nested === "auto");
}
export const captionChecks: Record<string, Check> = {
	wrappers: { run: wrappers },
	cues: { run: cues, media: true },
	captionIdle: { run: captionIdle, media: true },
	storyboard: { run: storyboard, media: true },
	nestedPreview: { run: nestedPreview },
	seekTap: { run: seekTap, media: true, touch: true },
};
