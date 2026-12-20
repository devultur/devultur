import { settle, slot } from "../server";
import { box, type Check, type Context, near } from "./context";
import { seekAtThreeQuarters } from "./seek";

async function layout({ page, open, verify }: Context) {
	await open("default", 752);
	const [play, seek, fullscreen, volume, captions, controls] = await Promise.all(
		["play", "seek", "fullscreen", "volume", "captions-menu", "controls"].map((name) => box(page, name)),
	);
	const look = await page.evaluate(() => {
		const root = document.querySelector("[data-slot=video-player]")!;
		const buttons = ["play", "mute", "fullscreen", "time"].map((name) => {
			const element = root.querySelector(`[data-slot=video-player-${name}]`)!;
			const rect = element.getBoundingClientRect();
			const icon = element.querySelector("svg")?.getBoundingClientRect();
			return {
				name,
				width: icon?.width,
				height: icon?.height,
				hit: element.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)),
			};
		});
		const popup = document.createElement("div"),
			dialog = document.createElement("dialog");
		popup.setAttribute("popover", "manual");
		root.append(popup, dialog);
		dialog.showModal();
		return {
			buttons,
			dialog: getComputedStyle(dialog).position,
			popup: getComputedStyle(popup).position,
			isolation: getComputedStyle(root).isolation,
		};
	});
	verify(
		"buttons",
		look,
		look.buttons.every((item) => item.hit && (item.name === "time" || (item.width === 20 && item.height === 20))) &&
			look.dialog === "fixed" &&
			look.popup === "fixed" &&
			look.isolation === "isolate",
	);
	verify(
		"row",
		{ play, seek, fullscreen, volume, captions, controls },
		near(play.height, 36) &&
			near(fullscreen.right, controls.right - 12, 2) &&
			captions.x > volume.right + 100 &&
			play.top >= seek.bottom - 1 &&
			near(play.y, fullscreen.y),
	);
	await open("custom");
	const custom = await page.locator("button").allTextContents();
	verify("replace icons", custom, custom.join() === "Start,Quiet,Expand" && (await page.locator("svg").count()) === 0);
}
async function sizing({ page, open, verify }: Context) {
	for (const fixture of ["fixed", "classic", "portrait", "unsized"] as const) {
		await open(fixture, fixture === "unsized" ? 800 : 1200);
		const player = await box(page, ""),
			video = await box(page, "video"),
			controls = await box(page, "controls");
		const ratio = await page
			.locator("video")
			.evaluate((element: HTMLVideoElement) => element.videoWidth / element.videoHeight);
		verify(
			fixture,
			{ player, video, controls, ratio },
			controls.bottom <= player.bottom + 0.5 &&
				video.bottom <= player.bottom + 0.5 &&
				near(player.height, fixture === "fixed" ? 500 : (player.width * 9) / 16, 2) &&
				near(ratio, fixture === "classic" ? 4 / 3 : fixture === "portrait" ? 9 / 16 : 16 / 9, 0.01),
		);
	}
	await open("portrait", 1200);
	await page.getByRole("button", { name: "Fullscreen" }).click();
	await page.waitForFunction(() => !!document.fullscreenElement);
	await settle(page);
	const controls = await box(page, "controls");
	const height = await page.evaluate(() => innerHeight);
	verify("fullscreen", { controls, height }, controls.bottom <= height + 0.5);
}
export async function aboveSeek(page: Parameters<typeof box>[0]) {
	const big = await box(page, "big-play"),
		seek = await box(page, "seek");
	const hit = await page
		.locator(slot("big-play"))
		.first()
		.evaluate((element) => {
			const rect = element.getBoundingClientRect();
			return element.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
		});
	return { hit, bottom: big.bottom, seek: seek.top, clear: big.bottom <= seek.top + 0.5 };
}
const widths = [320, 343, 358, 360, 375, 390, 412, 430, 480, 560, 800];
async function seekTargets(page: Context["page"], allowOverlap: boolean) {
	return page.locator(slot("seek")).evaluate((seek, allowCircle) => {
		const big = document.querySelector('[data-slot="video-player-big-play"]')!;
		const control = seek.querySelector('[data-slot="slider-control"]');
		const player = seek.closest('[data-slot="video-player"]')!.getBoundingClientRect();
		const circle = big.getBoundingClientRect();
		const rect = seek.getBoundingClientRect();
		const radius = circle.width / 2;
		let opacity = 1;
		for (let element: Element | null = big; element; element = element.parentElement) {
			opacity *= Number(getComputedStyle(element).opacity);
		}
		const misses = [];
		let intercepted = 0;
		let samples = 0;
		const columns = allowCircle ? Math.floor(rect.width) : 21;
		for (const fraction of [0.15, 0.5, 0.85]) {
			const y = rect.y + rect.height * fraction;
			for (let column = 0; column < columns; column++) {
				const x = rect.x + 1 + ((rect.width - 2) * column) / (columns - 1);
				const target = document.elementFromPoint(x, y);
				const distance = Math.hypot(x - circle.x - radius, y - circle.y - radius);
				const isCircle = big.contains(target);
				const isSeek = control?.contains(target) ?? false;
				samples++;
				if (isCircle) intercepted++;
				// Hit testing can round a boundary by one CSS pixel. A third element never owns the point.
				const valid = isSeek
					? !allowCircle || distance >= radius - 1
					: allowCircle && isCircle && distance <= radius + 1;
				if (!valid) misses.push({ x, y, distance, slot: target?.closest("[data-slot]")?.getAttribute("data-slot") });
			}
		}
		return {
			samples,
			intercepted,
			opacity,
			visible: circle.width > 0 && circle.height > 0 && opacity > 0 && getComputedStyle(big).visibility === "visible",
			centerOffsetX: circle.x + circle.width / 2 - (player.x + player.width / 2),
			centerOffsetY: circle.y + circle.height / 2 - (player.y + player.height / 2),
			misses: misses.slice(0, 5),
			width: circle.width,
			height: circle.height,
			radius: getComputedStyle(big).borderRadius,
		};
	}, allowOverlap);
}

async function placement({ page, open, verify, profile }: Context) {
	await open();
	const big = await box(page, "big-play"),
		player = await box(page, "");
	const look = await page.locator(slot("big-play")).evaluate((element) => ({
		radius: getComputedStyle(element).borderRadius,
		icon: element.querySelector("svg")?.getBoundingClientRect().width,
		hidden: element.getAttribute("aria-hidden"),
		tab: element.getAttribute("tabindex"),
	}));
	verify(
		"center",
		{ big, player, look },
		near(big.width, 64) &&
			near(big.height, 64) &&
			look.hidden === "true" &&
			look.tab === "-1" &&
			look.radius === "50%" &&
			near(look.icon ?? 0, 28.8) &&
			near(big.x + 32, player.x + 320) &&
			near(big.y + 32, player.y + (player.height - 72) / 2),
	);
	for (const width of profile === "quick" ? [320, 390] : widths) {
		await page.setViewportSize({ width: width + 48, height: 800 });
		await settle(page);
		const position = await aboveSeek(page);
		const targets = await seekTargets(page, false);
		verify(
			"phone hit",
			{ width, ...position, targets },
			position.hit && position.clear && targets.visible && !targets.misses.length,
		);
	}
	await open("nested", 312);
	const targets = await seekTargets(page, true);
	await verifyCircle(page, verify, "wrapped circle", targets);
}
async function verifyCircle(
	page: Context["page"],
	verify: Context["verify"],
	assertion: string,
	targets: Awaited<ReturnType<typeof seekTargets>>,
) {
	const hit = await aboveSeek(page);
	verify(
		assertion,
		{ hit, targets },
		hit.hit &&
			targets.visible &&
			!hit.clear &&
			targets.intercepted > 0 &&
			targets.intercepted < targets.samples &&
			near(targets.centerOffsetX, 0, 0.5) &&
			near(targets.centerOffsetY, 0, 0.5) &&
			targets.radius === "50%" &&
			near(targets.width, 64, 0.5) &&
			near(targets.height, 64, 0.5) &&
			!targets.misses.length,
	);
}
async function loadedSeek(context: Context) {
	const { page, open, verify } = context;
	for (const fixture of ["default", "nested"] as const) {
		const width = fixture === "nested" ? 312 : 390;
		await open(fixture, width);
		const ready = await page.locator(slot("seek")).evaluate((element) => {
			const control = element.querySelector("[data-slot=slider-control]");
			return {
				duration: document.querySelector("video")!.duration,
				controller: window.player.getState()?.duration,
				enabled: !!control && !control.hasAttribute("data-disabled"),
			};
		});
		const targets = await seekTargets(page, fixture === "nested");
		if (fixture === "nested") await verifyCircle(page, verify, "loaded wrapped circle", targets);
		verify(
			"enabled seek target",
			{ fixture, ready, targets },
			ready.enabled &&
				ready.duration > 0 &&
				ready.controller === ready.duration &&
				targets.visible &&
				targets.samples > 0 &&
				!targets.misses.length,
		);
		await seekAtThreeQuarters(context, fixture, width);
	}
}
async function lifecycle({ page, open, verify }: Context) {
	await open();
	const big = page.locator(slot("big-play"));
	await big.click();
	await page.waitForFunction(() => window.player.getState()?.playing);
	const state = await page.evaluate(() => {
		const root = document.querySelector("[data-slot=video-player]")!;
		const overlay = document.createElement("div");
		overlay.style.cssText = "position:absolute;inset:0";
		root.append(overlay);
		const seek = root.querySelector("[data-slot=video-player-seek]")!;
		const rect = seek.getBoundingClientRect();
		const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === overlay;
		overlay.remove();
		return {
			hit,
			started: root.hasAttribute("data-started"),
			focused: root === document.activeElement,
			seek: getComputedStyle(seek).zIndex,
		};
	});
	verify(
		"handover",
		state,
		state.hit && state.started && state.focused && state.seek === "auto" && (await big.count()) === 0,
	);
	await page.keyboard.press("k");
	await page.waitForFunction(() => !window.player.getState()?.playing, null, { timeout: 1500 }).catch(() => {});
	const paused = await page.evaluate(
		() => document.querySelector("video")!.paused && window.player.getState()?.playing === false,
	);
	const buttons = await big.count();
	verify("pause", { buttons, paused }, paused && buttons === 0);
	await page.evaluate(() => window.replaceSource());
	await page.waitForFunction(() => document.querySelector("video")?.videoWidth === 240);
	await settle(page);
	const reset = await big.count();
	verify("new source", { reset }, reset === 1);
	await big.focus();
	await page.evaluate(() => window.player.play());
	await settle(page);
	const active = await page.evaluate(() => document.activeElement?.getAttribute("data-slot"));
	verify("recovery", { active }, active === "video-player");
}
async function taps({ page, engine, open, verify, profile }: Context) {
	for (const width of profile === "quick" ? [320, 390] : widths) {
		await open("default", width);
		const big = await box(page, "big-play");
		const pointer = engine === "chromium" ? page.touchscreen : page.mouse;
		const x = big.left + big.width / 2,
			y = big.top + big.height / 2;
		if ("tap" in pointer) await pointer.tap(x, y);
		else await pointer.click(x, y);
		await page.waitForFunction(() => window.player.getState()?.playing || window.player.getState()?.currentTime);
		const state = await page.evaluate(() => ({
			time: window.player.getState()!.currentTime,
			playing: window.player.getState()!.playing,
		}));
		verify("start", { width, ...state }, state.playing && state.time < 1.5);
	}
}
export const playerChecks: Record<string, Check> = {
	layout: { run: layout },
	sizing: { run: sizing, media: true },
	placement: { run: placement },
	loadedSeek: { run: loadedSeek, media: true, touch: true },
	lifecycle: { run: lifecycle, media: true },
	taps: { run: taps, media: true, touch: true },
};
