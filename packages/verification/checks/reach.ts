import type { Page } from "playwright";
import type { Fixture } from "../fixtures";
import { fixtureScope, settle, slot } from "../server";
import { box, type Check, type Context, near } from "./context";

const controls = slot("controls");
const sweepFixtures = ["railRem", "stackRem", "rail", "stacked", "railFloat"] as const;
const variants: Fixture[] = [
	"twoControls",
	"twoControlsReversed",
	"centerCluster",
	"insetTitle",
	"translateCluster",
	"marginStack",
	"fracStack",
	"bordered",
	"floating",
	"split",
	"drawer",
	...sweepFixtures,
];
export async function measure(page: Page, fixture: Fixture) {
	const target = fixtureScope(page, fixture);
	const groups = target.locator(controls);
	const isLast = [
		"twoControls",
		"centerCluster",
		"insetTitle",
		"translateCluster",
		"rail",
		"railRem",
		"railFloat",
		"marginStack",
	].includes(fixture);
	return (isLast ? groups.last() : groups.first()).evaluate((element) => {
		const root = element.closest<HTMLElement>('[data-slot="video-player"]')!;
		const player = root.getBoundingClientRect();
		const group = element.getBoundingClientRect();
		const zoom = Number(getComputedStyle(document.documentElement).zoom) || 1;
		const written = Number.parseFloat(root.style.getPropertyValue("--dvltr-controls-reach"));
		const expected = (player.bottom - group.top) / zoom - Number.parseFloat(getComputedStyle(element).paddingTop);
		return { written, expected, height: player.height / zoom, width: player.width / zoom };
	});
}
async function compare({ page, verify }: Context, fixture: Fixture) {
	const measurement = await measure(page, fixture);
	verify(fixture, measurement, near(measurement.written, measurement.expected));
	return measurement;
}
async function geometry(context: Context) {
	const { page, open, verify } = context;
	for (const fixture of variants) {
		const widths =
			fixture === "fracStack"
				? [390, 640, 800]
				: fixture === "split"
					? [312, 352]
					: [fixture === "insetTitle" || fixture === "translateCluster" ? 390 : 640];
		for (const width of widths) {
			await open(fixture, width);
			const { written } = await compare(context, fixture);
			if (fixture === "floating") verify("floating gap", { written }, written === 96);
			if (fixture === "twoControlsReversed") {
				const id = await page.locator(controls).last().getAttribute("id");
				verify("distinct parts", { id, written }, id === "title-bar" && written === 72);
			}
			if (fixture === "drawer") {
				await page.evaluate(() => (document.documentElement.style.zoom = "1.25"));
				await settle(page);
				await compare(context, fixture);
			}
			if (["insetTitle", "fracStack", "split", "stacked", "floating"].includes(fixture)) {
				const big = await box(page, "big-play"),
					seek = await box(page, "seek");
				verify("clear seek", { fixture, width, bottom: big.bottom, top: seek.top }, big.bottom <= seek.top + 0.5);
			}
		}
	}
}
async function update(context: Context) {
	const { page, open, verify } = context;
	for (const fixture of ["hidden", "tab"] as const) {
		await open(fixture, 360);
		const hidden = await page
			.locator(slot(""))
			.evaluate((element) => (element as HTMLElement).style.getPropertyValue("--dvltr-controls-reach"));
		if (fixture === "tab") verify("hidden write", { hidden }, hidden === "");
		await page.locator("#app").evaluate((element) => element.removeAttribute("style"));
		await settle(page);
		await compare(context, fixture);
	}
	await open("frame");
	await compare(context, "frame");
	await open("nestedPlayer");
	const inner = await page.locator("[data-name=inner]").evaluate((element) => {
		const rect = element.getBoundingClientRect();
		const big = element.querySelector("button")!.getBoundingClientRect();
		return {
			reach: getComputedStyle(element).getPropertyValue("--dvltr-controls-reach").trim(),
			delta: big.top + big.height / 2 - rect.top - rect.height / 2,
		};
	});
	verify("independent player", inner, !inner.reach && near(inner.delta, 0, 1));
	await open("liveBar", 340);
	const before = await compare(context, "liveBar");
	await page.evaluate(() => window.hideLive());
	await settle(page);
	const after = await compare(context, "liveBar");
	verify("detach", { before, after }, after.written < before.written && (await page.locator(controls).count()) === 1);
	await page
		.locator("[data-name=app-wrapper]")
		.evaluate((element) => element.append(Object.assign(document.createElement("div"), { textContent: "Extra row" })));
	await settle(page);
	const grown = await compare(context, "liveBar");
	verify("wrapper resized", { grown }, grown.written > after.written);
}
async function restyle(context: Context) {
	const { open, page, verify } = context;
	await open("floating");
	const before = await compare(context, "floating");
	await page.locator(controls).evaluate((element) => ((element as HTMLElement).style.marginBottom = "72px"));
	await settle(page);
	const after = await compare(context, "floating");
	verify("margin", { before, after }, after.written === before.written + 48);
	await open("stacked");
	await page.addStyleTag({ content: ".lift {margin-bottom:42px}" });
	await page.locator("[data-name=app-wrapper]").evaluate((element) => element.classList.add("lift"));
	await settle(page);
	await compare(context, "stacked");
	await open();
	await page.addStyleTag({ content: `[data-started] ${controls}{margin-bottom:48px}` });
	await page.locator(slot("")).evaluate((element) => element.setAttribute("data-started", ""));
	await settle(page);
	await compare(context, "default");
}
async function transition({ page, open, verify }: Context, isStopped = false) {
	await open();
	const before = await measure(page, "default");
	if (isStopped)
		await page
			.locator(controls)
			.evaluate((element) => element.addEventListener("transitionend", (event) => event.stopPropagation()));
	await page.addStyleTag({
		content: `${controls}{transition:margin-bottom 150ms} [data-started] ${controls}{margin-bottom:48px}`,
	});
	await settle(page);
	await page.locator(slot("")).evaluate((element) => element.setAttribute("data-started", ""));
	await settle(page);
	await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));
	await settle(page);
	const after = await measure(page, "default");
	verify(
		isStopped ? "captured end" : "transitionend",
		{ before, after },
		before.written === 72 && after.written === 120,
	);
}
async function resize({ open, page, verify }: Context) {
	await open();
	await page.setViewportSize({ width: 688, height: 650 });
	await page.addStyleTag({
		content:
			"@media (min-height: 700px) { [data-slot=video-player] [data-slot=video-player-controls] { margin-bottom:48px } }",
	});
	await settle(page);
	const before = await measure(page, "default");
	await page.setViewportSize({ width: 688, height: 900 });
	await settle(page);
	const after = await measure(page, "default");
	verify(
		"height media query",
		{ before, after },
		before.written === 72 && after.written === 120 && after.height === before.height,
	);
}
async function sweep({ open, page, verify }: Context) {
	for (const fixture of sweepFixtures) {
		await open(fixture);
		for (const font of [14.56, 15, 16]) {
			await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}px`), font);
			const samples = [];
			for (let width = 480; width <= 960; width += 8) {
				await page.setViewportSize({ width: width + 48, height: 900 });
				await settle(page);
				samples.push(await measure(page, fixture));
			}
			const misses = samples.filter((sample) => !near(sample.written, sample.expected));
			verify("fractional widths", { fixture, font, count: samples.length, misses, samples }, !misses.length);
		}
	}
}
async function observers({ page, open, verify }: Context) {
	await open();
	const values = await page.evaluate(async () => {
		const root = document.querySelector('[data-slot="video-player"]')!;
		const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetTop")!;
		let reads = 0,
			writes = 0;
		Object.defineProperty(HTMLElement.prototype, "offsetTop", {
			configurable: true,
			get() {
				reads++;
				return descriptor.get!.call(this);
			},
		});
		new MutationObserver((records) => (writes += records.length)).observe(root, { attributeFilter: ["style"] });
		window.player.setCaption("es");
		await window.player.play();
		await new Promise((resolve) => setTimeout(resolve, 4000));
		window.player.pause();
		Object.defineProperty(HTMLElement.prototype, "offsetTop", descriptor);
		return { reads, writes, time: window.player.getState()!.currentTime };
	});
	verify("stable playback", values, values.writes === 0 && values.reads >= 7 && values.reads <= 14 && values.time > 2);
}
export const reachChecks: Record<string, Check> = {
	geometry: { run: geometry },
	update: { run: update, withoutPolling: true },
	restyle: { run: restyle, withoutPolling: true },
	transition: { run: transition, withoutPolling: true },
	capturedEnd: { run: (context) => transition(context, true), withoutPolling: true },
	resize: { run: resize, withoutPolling: true },
	sweep: { run: sweep, deep: true },
	observers: { run: observers, media: true },
};
