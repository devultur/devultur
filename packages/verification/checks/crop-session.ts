import { type SessionFixture, sessionFixtures } from "../crop-session-fixtures";
import { settle } from "../server";
import type { Context } from "./context";
import { acceptance } from "./crop-acceptance";
import { nativeScale } from "./crop-boundary";
import { down } from "./crop-commit";
import { snapshot } from "./crop-lifecycle";
import { checkOrder } from "./crop-order";

const viewport = '[data-slot="image-cropper-viewport"]';
async function exportFrame({ page, verify }: Context, tag: number) {
	const { crop } = await snapshot(page);
	await page.getByRole("button", { name: "Confirm" }).click();
	await page.waitForFunction(() => window.cropFiles.length === 1);
	const file = await page.evaluate(async () => {
		const png = await createImageBitmap(window.cropFiles[0]);
		try {
			const context = document.createElement("canvas").getContext("2d")!;
			context.drawImage(png, 0, 0);
			return { width: png.width, height: png.height, first: [...context.getImageData(0, 0, 1, 1).data] };
		} finally {
			png.close();
		}
	});
	// Decode a full source coordinate instead of comparing the two low bytes.
	const [red, green, blue, alpha] = file.first;
	const tile = blue! - tag;
	const origin = { x: red! + 256 * (tile % 4), y: green! + 256 * Math.floor(tile / 4) };
	verify(
		"session export",
		{ crop, file, tag, origin },
		!!crop &&
			file.width === crop.width &&
			file.height === crop.height &&
			alpha === 255 &&
			tile >= 0 &&
			tile < 12 &&
			origin.x === (crop.flipX ? 999 - crop.x : crop.x) &&
			origin.y === crop.y,
	);
}
async function zoomSequence(context: Context, fixture: SessionFixture) {
	const { page, verify } = context;
	const target = page.locator(viewport);
	const wheel = fixture.includes("Wheel") && !fixture.endsWith("BeforeWheel");
	const crossing = fixture.includes("Before");
	const loading = fixture.endsWith("Loading");
	const back = fixture.endsWith("Return") || loading;
	const first = fixture.endsWith("First");
	const slider = page.getByLabel("Zoom");
	const rect = await page.getByRole("slider", { name: "Selection" }).boundingBox();
	if (!rect) throw Error("Missing selection");
	const pinch = fixture.endsWith("Pinch") && !crossing;
	const primary = { ...down, pointerType: "touch", pointerId: 1, clientX: rect.x + 500, clientY: rect.y + 100 };
	const secondary = { ...primary, pointerId: 2, isPrimary: false, clientX: rect.x + 545 };
	const moved = { ...secondary, clientX: rect.x + 560 };
	async function pan() {
		await target.dispatchEvent("pointerdown", down);
		await target.dispatchEvent("pointermove", { ...down, clientY: 79 });
		await settle(page);
	}
	if (pinch) {
		await target.dispatchEvent("pointerdown", primary);
		await target.dispatchEvent("pointerdown", secondary);
		await target.dispatchEvent("pointermove", moved);
		await settle(page);
	} else if (!first && !back && !crossing) await pan();
	const before = await snapshot(page);
	if (pinch) verify("pinch moved", before, before.crop?.width === 600 && before.events.length === 0);
	const center = { clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2 };
	async function applyZoom(wheel: boolean) {
		if (wheel)
			await target.dispatchEvent("wheel", {
				deltaY: -30,
				...center,
			});
		else
			await slider.evaluate((el) => {
				Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, "1.8");
				el.dispatchEvent(new Event("input", { bubbles: true }));
			});
	}
	await applyZoom(wheel);
	await settle(page);
	const zoomed = await snapshot(page);
	verify("zoom moved", zoomed, !!zoomed.crop && zoomed.crop.width < 800 && zoomed.crop.width !== before.crop?.width);
	if (crossing) {
		const contacts = [primary, moved];
		const touch = fixture.endsWith("BeforePinch");
		if (touch) {
			await target.dispatchEvent("pointerdown", primary);
			await target.dispatchEvent("pointerdown", secondary);
			await target.dispatchEvent("pointermove", moved);
		} else await applyZoom(!wheel);
		await page.waitForTimeout(360);
		if (touch) {
			for (const contact of contacts) await target.dispatchEvent("pointerup", { ...contact, buttons: 0 });
		} else await slider.dispatchEvent("change");
		await settle(page);
		const after = await snapshot(page);
		const reason = touch ? "pinch" : wheel ? "zoom-input" : "wheel";
		const prior = wheel ? "wheel" : "zoom-input";
		const expected = [
			`a:${prior}:${zoomed.crop?.width}:${zoomed.crop?.y}`,
			`a:${reason}:${after.crop?.width}:${after.crop?.y}`,
		];
		verify(
			"session boundary",
			{ zoomed, after, expected },
			after.events.join() === expected.join() && after.crop?.width !== zoomed.crop?.width,
		);
		return exportFrame(context, 31);
	}
	if (loading) {
		await page.getByRole("button", { name: "Swap" }).evaluate((el) => (el as HTMLElement).click());
		await settle(page);
		if (wheel) await page.waitForTimeout(360);
		else await slider.dispatchEvent("change");
		await settle(page);
		const loadingPhoto = await snapshot(page);
		verify("pending photo", loadingPhoto, loadingPhoto.events.length === 0);
		await page.getByRole("button", { name: "Apply" }).click();
		await page.waitForFunction(() => window.cropEvents.length > 0);
		const loaded = await snapshot(page);
		verify("new photo", loaded, loaded.events.join() === "b:image-load:1000:0" && loaded.crop?.width === 1000);
		return exportFrame(context, 67);
	}
	if (back) {
		for (let i = 0; i < 2; i++) {
			await page.getByRole("button", { name: "Swap" }).evaluate((el) => (el as HTMLElement).click());
			await settle(page);
			await page.locator("img").evaluate((el) => (el as HTMLImageElement).decode());
		}
	} else if (first) await pan();
	else if (pinch) {
		for (const contact of wheel ? [primary, moved] : [moved, primary])
			await target.dispatchEvent("pointerup", { ...contact, buttons: 0 });
	} else await target.dispatchEvent("pointerup", { ...down, clientY: 79, buttons: 0 });
	if (wheel) await page.waitForTimeout(360);
	else await slider.dispatchEvent("change");
	if (first) await target.dispatchEvent("pointercancel", { ...down, buttons: 0 });
	await settle(page);
	const final = await snapshot(page);
	const reason = first ? (wheel ? "wheel" : "zoom-input") : pinch ? "pinch" : "drag";
	const expected = back
		? fixture.includes("Free")
			? "b:image-load:1000:0,a:image-load:1000:0"
			: ""
		: `a:${reason}:${zoomed.crop?.width}:${zoomed.crop?.y}`;
	const accepted = back
		? fixture.includes("Free")
			? final.crop?.width === 1000 && final.crop.height === 600 && final.crop.x === 0 && final.crop.y === 0
			: final.crop?.width === 600 && final.crop.y === 120
		: JSON.stringify(final.crop) === JSON.stringify(zoomed.crop);
	verify("separate sessions", { zoomed, final, expected }, accepted && final.events.join() === expected);
	await exportFrame(context, 31);
}
async function command(context: Context, fixture: SessionFixture) {
	const { page, verify } = context;
	const effect = fixture.endsWith("Effect") || fixture.endsWith("Layout");
	if (effect) await page.getByRole("button", { name: "Apply" }).click();
	else if (fixture.endsWith("Controller"))
		await page.evaluate(() => window.cropper.setCrop({ ...window.cropper.getCrop()!, y: 43 }));
	else await page.getByRole("slider", { name: fixture.includes("Box") ? "Top edge" : "Selection" }).press("ArrowUp");
	await settle(page);
	const after = await snapshot(page);
	const expected = fixture.endsWith("Effect") ? "a:imperative:800:32" : "a:imperative:500:144";
	verify(
		"command owner",
		after,
		effect
			? after.events.join() === expected && after.crop?.y === (fixture.endsWith("Effect") ? 32 : 144)
			: after.events.length === 0 && after.crop?.width === 600 && after.crop.y === 120,
	);
	await exportFrame(context, effect || fixture.endsWith("RoundTrip") ? 31 : 67);
}
async function customReason(context: Context, fixture: SessionFixture) {
	const { page, verify } = context;
	const reason = fixture.endsWith("Ratio")
		? "aspect-ratio-change"
		: fixture.endsWith("Pinch")
			? "pinch"
			: fixture.endsWith("Drag")
				? "drag"
				: fixture.endsWith("Wheel")
					? "wheel"
					: "zoom-input";
	if (reason === "aspect-ratio-change") await page.getByRole("button", { name: "Apply" }).click();
	else if (fixture.includes("Attached"))
		await page.evaluate<boolean, typeof reason>(
			(label) => window.cropper.setZoom(2, { reason: label, event: new Event("adjust") }),
			reason,
		);
	else await page.evaluate<boolean, typeof reason>((label) => window.cropper.setZoom(2, { reason: label }), reason);
	await settle(page);
	const after = await snapshot(page);
	verify(
		"adjusted command",
		{ reason, after },
		after.crop?.y === 44 && after.events.join() === `a:${reason}:${after.crop?.width}:44`,
	);
	await exportFrame(context, 31);
}
function session(fixture: SessionFixture) {
	return async (context: Context) => {
		await context.open(fixture, 1100);
		await nativeScale(context.page, 1000);
		if (fixture.includes("Accept")) {
			if (await acceptance(context, fixture)) await exportFrame(context, 31);
			return;
		}
		if (fixture.includes("Order")) {
			const tag = await checkOrder(context, fixture);
			if (tag !== undefined) await exportFrame(context, tag);
			return;
		}
		if (fixture.includes("Reason")) return customReason(context, fixture);
		if (/Slider|Wheel/.test(fixture)) return zoomSequence(context, fixture);
		return command(context, fixture);
	};
}
export const sessionChecks = Object.fromEntries(
	(Object.keys(sessionFixtures) as SessionFixture[]).map((fixture) => [fixture, { run: session(fixture) }]),
);
