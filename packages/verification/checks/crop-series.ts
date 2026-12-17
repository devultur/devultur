import { nextInput, type SeriesFixture, seriesFixtures } from "../crop-series-fixtures";
import { settle } from "../server";
import type { Context } from "./context";
import { nativeScale } from "./crop-boundary";
import { down } from "./crop-commit";
import { checkExport, snapshot } from "./crop-lifecycle";

async function openSeries({ open, page }: Context, fixture: SeriesFixture) {
	await open(fixture, 1100);
	await nativeScale(page, 1000);
	return fixture.includes("Box")
		? page.getByRole("slider", { name: "Top edge" })
		: page.locator('[data-slot="image-cropper-viewport"]');
}
async function zoom(context: Context, fixture: SeriesFixture) {
	const { page, verify } = context;
	const target = await openSeries(context, fixture);
	const wheel = fixture.includes("Wheel");
	const change = fixture.endsWith("Photo");
	const next = fixture.endsWith("Next");
	const slider = page.getByLabel("Zoom");
	const bounds = await page.getByRole("slider", { name: "Selection" }).boundingBox();
	if (!bounds) throw Error("Missing frame");
	async function move(value: number, deltaY: number) {
		if (wheel)
			await target.dispatchEvent("wheel", {
				deltaY,
				clientX: bounds!.x + bounds!.width / 2,
				clientY: bounds!.y + bounds!.height / 2,
			});
		else
			await slider.evaluate((node, value) => {
				Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(node, String(value));
				node.dispatchEvent(new Event("input", { bubbles: true }));
			}, value);
		await settle(page);
	}
	async function end() {
		if (wheel) await page.waitForTimeout(360);
		else await slider.dispatchEvent("change");
		await settle(page);
	}
	await move(2, -Math.log(1.6) * 100);
	const first = await snapshot(page);
	verify("first zoom", first, first.crop?.width === 500 && first.events.length === 0);
	if (change) await page.evaluate(() => window.applyOwnerCrop("photo"));
	else await move(1.25, Math.log(1.6) * 100);
	await end();
	const returned = await snapshot(page);
	const reason = wheel ? "wheel" : "zoom-input";
	const y = next ? 60 : 44;
	verify(
		"zoom series end",
		returned,
		returned.crop?.width === 800 &&
			returned.crop.y === y &&
			returned.events.join() === (change ? "photo" : next ? "" : `${reason}:44:800`),
	);
	if (next) {
		await page.evaluate(() => window.applyOwnerCrop("snap"));
		await move(1.25, Math.log(4 / 3) * 100);
		await end();
		const last = await snapshot(page);
		verify(
			"independent zoom",
			last,
			last.crop?.width === 800 && last.crop.y === 60 && last.events.join() === `snap,${reason}:60:800`,
		);
	}
	const file = await checkExport(context, 100);
	verify("series origin", file, file.topLeft.join() === (change ? "255,0,0,255" : next ? "4,5,6,255" : "0,255,0,255"));
}
async function gesture(context: Context, fixture: SeriesFixture) {
	const { page, verify } = context;
	const target = await openSeries(context, fixture);
	const box = fixture.includes("Box");
	const photo = fixture.endsWith("Photo");
	const key = fixture.endsWith("Key");
	const translate = fixture.endsWith("Translate");
	const follow = nextInput[fixture];
	const aim = box ? 39 : 77;
	if (key) await page.getByRole("slider", { name: box ? "Top edge" : "Selection" }).press("ArrowUp");
	else {
		const contact = fixture.endsWith("Stop") ? { ...down, pointerType: "pen" } : down;
		await target.dispatchEvent("pointerdown", contact);
		await target.dispatchEvent("pointermove", { ...contact, clientY: 79 });
		await page.waitForFunction((y) => window.cropper.getCrop()?.y === y, aim);
		await target.evaluate(
			(node, { input, follow }) => {
				node.dispatchEvent(new PointerEvent("pointerup", input));
				if (follow) node.dispatchEvent(new Event(follow, { bubbles: true }));
			},
			{ input: { ...contact, buttons: 0, clientY: 79, bubbles: true }, follow },
		);
	}
	await settle(page);
	if (fixture.endsWith("Stop")) {
		const released = await snapshot(page);
		const dragging = await page.locator("[data-dragging]").count();
		verify(
			"released before hover",
			{ released, dragging },
			dragging === 0 && released.events.join() === `drag:${aim}:800`,
		);
		await target.dispatchEvent("pointermove", { ...down, pointerType: "pen", clientY: 95, buttons: 0 });
	}
	await settle(page);
	const after = await snapshot(page);
	const active = await page.locator("[data-dragging]").count();
	const y = key ? 48 : translate ? 32 : photo || follow ? 44 : aim;
	const drag = `drag:${aim}:800`;
	const expected = key
		? "step-key:48:800"
		: translate
			? "imperative:32:800"
			: photo
				? "photo"
				: follow === "mouseup"
					? `edit,${drag}`
					: follow
						? `${drag},edit`
						: drag;
	verify(
		"gesture decision",
		{ after, active, expected },
		active === 0 && after.crop?.y === y && after.events.join() === expected,
	);
	const file = await checkExport(
		context,
		100,
		box && !(photo || follow) ? 540 - (translate ? 39 : key ? 59 : aim) : 480,
	);
	const pixel = photo
		? "255,0,0,255"
		: follow
			? "0,255,0,255"
			: key
				? "48,96,144,255"
				: translate
					? "32,64,96,255"
					: box
						? "1,2,3,255"
						: "255,136,0,255";
	verify("gesture row", file, file.topLeft.join() === pixel);
}
async function pinch(context: Context, fixture: SeriesFixture) {
	const { page, verify } = context;
	const photo = fixture.endsWith("Photo");
	const arrow = fixture.endsWith("Arrow");
	for (const primaryFirst of [true, false]) {
		const target = await openSeries(context, fixture);
		const bounds = await page.getByRole("slider", { name: "Selection" }).boundingBox();
		if (!bounds) throw Error("Missing selection");
		const first = { ...down, pointerType: "touch", pointerId: 1, clientX: bounds.x + 500, clientY: bounds.y + 100 };
		const second = { ...first, pointerId: 2, isPrimary: false, clientX: bounds.x + 545 };
		await target.dispatchEvent("pointerdown", first);
		await target.dispatchEvent("pointerdown", second);
		await target.dispatchEvent("pointermove", { ...second, clientX: bounds.x + 560 });
		await settle(page);
		if (!photo) {
			if (arrow) await page.getByRole("slider", { name: "Selection" }).press("ArrowUp");
			else await page.evaluate(() => window.cropper.setZoom(2));
			await target.dispatchEvent("pointermove", { ...second, clientX: bounds.x + 600 });
		}
		const before = await snapshot(page);
		const last = primaryFirst ? second : first;
		await target.dispatchEvent("pointerup", { ...(primaryFirst ? first : second), buttons: 0 });
		await target.dispatchEvent("pointerup", { ...last, buttons: 0 });
		await settle(page);
		const after = await snapshot(page);
		const expected = photo
			? "photo"
			: [...before.events, `pinch:${before.crop?.y}:${before.crop?.width}:${last.pointerId}`].join();
		verify(
			"pinch owner",
			{ primaryFirst, before, after, expected },
			after.events.join() === expected &&
				after.crop?.width === (photo ? 800 : 360) &&
				after.crop.y === (photo ? 44 : 104),
		);
		if (photo) await checkExport(context, 100);
		else {
			await page.getByRole("button", { name: "Confirm" }).click();
			await page.waitForFunction(() => window.cropFiles.length === 1);
			const dimensions = await page.evaluate(async () => {
				const png = await createImageBitmap(window.cropFiles[0]);
				try {
					return [png.width, png.height];
				} finally {
					png.close();
				}
			});
			verify("pinch size", dimensions, dimensions.join() === "360,216");
		}
	}
}
export const seriesChecks = Object.fromEntries(
	(Object.keys(seriesFixtures) as SeriesFixture[]).map((fixture) => {
		const run = fixture.startsWith("cropSeriesPinch")
			? pinch
			: fixture.startsWith("cropSeriesWheel") || fixture.startsWith("cropSeriesSlider")
				? zoom
				: gesture;
		return [fixture, { run: (context: Context) => run(context, fixture) }];
	}),
);
