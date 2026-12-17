import type { SessionFixture } from "../crop-session-fixtures";
import { settle } from "../server";
import type { Context } from "./context";
import { down } from "./crop-commit";
import { snapshot } from "./crop-lifecycle";

const viewport = '[data-slot="image-cropper-viewport"]';
export async function zoom({ page }: Context, wheel: boolean) {
	const rect = await page.getByRole("slider", { name: "Selection" }).boundingBox();
	if (!rect) throw Error("Missing selection");
	if (wheel)
		await page
			.locator(viewport)
			.dispatchEvent("wheel", { deltaY: -30, clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2 });
	else
		await page.getByLabel("Zoom").evaluate((el) => {
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, "1.8");
			el.dispatchEvent(new Event("input", { bubbles: true }));
		});
	await settle(page);
}
export async function finishZoom({ page }: Context, wheel: boolean) {
	if (wheel) await page.waitForTimeout(360);
	else await page.getByLabel("Zoom").dispatchEvent("change");
	await settle(page);
}
async function replace(context: Context, fixture: SessionFixture) {
	const { page, verify } = context;
	const back = fixture.endsWith("Back");
	if (fixture.endsWith("Key")) await page.getByRole("slider", { name: "Top edge" }).press("ArrowUp");
	else if (fixture.includes("Controller"))
		await page.evaluate(() => window.cropper.setCrop({ ...window.cropper.getCrop()!, y: 43 }));
	else {
		const wheel = fixture.includes("Wheel");
		await zoom(context, wheel);
		await finishZoom(context, wheel);
	}
	await settle(page);
	await page.locator("img").evaluate((img) => (img as HTMLImageElement).decode());
	const after = await snapshot(page);
	const accepted = fixture.includes("Free")
		? after.crop?.width === 800 && after.crop.y === 60
		: after.crop?.width === 600 && after.crop.y === 120;
	const expected = fixture.endsWith("FreeBoxSwapKey") ? "b:image-load:800:60" : "";
	verify("proposal source", after, accepted && after.events.join() === expected);
	return back ? 31 : 67;
}
async function preserveZoom(context: Context, fixture: SessionFixture) {
	const { page, verify } = context;
	const wheel = fixture.includes("Wheel");
	const first = { ...down, pointerId: 1, pointerType: "touch" };
	const second = { ...first, pointerId: 2, isPrimary: false, clientX: 545 };
	const contacts = fixture.includes("Still") ? (fixture.includes("Pair") ? [first, second] : [first]) : [];
	const target = page.locator(viewport);
	for (const contact of contacts) await target.dispatchEvent("pointerdown", contact);
	await zoom(context, wheel);
	if (fixture.endsWith("Key")) await page.getByRole("slider", { name: "Selection" }).press("ArrowUp");
	if (fixture.endsWith("Controller"))
		await page.evaluate(() => window.cropper.setCrop({ ...window.cropper.getCrop()!, y: 43 }));
	const saved = fixture.includes("Saved");
	if (saved) await finishZoom(context, wheel);
	if (fixture.endsWith("Pressure")) await target.dispatchEvent("pointermove", { ...contacts.at(-1), pressure: 0.7 });
	if (fixture.endsWith("Escape")) await page.keyboard.press("Escape");
	else if (fixture.endsWith("Blur")) await page.evaluate(() => window.dispatchEvent(new Event("blur")));
	else if (fixture.endsWith("Abort")) await target.dispatchEvent("pointercancel", { ...first, buttons: 0 });
	else for (const contact of contacts.reverse()) await target.dispatchEvent("pointerup", { ...contact, buttons: 0 });
	if (!saved) await finishZoom(context, wheel);

	const after = await snapshot(page);
	const expected = wheel ? "a:wheel:593:122" : "a:zoom-input:556:133";
	verify(
		"preserved zoom",
		after,
		after.events.join() === expected &&
			after.crop?.width === (wheel ? 593 : 556) &&
			after.crop.y === (wheel ? 122 : 133),
	);
}
async function runCommand(context: Context, fixture: SessionFixture) {
	const { page, verify } = context;
	if (fixture.endsWith("Sequence") || fixture.endsWith("Effect"))
		await page.getByRole("button", { name: "Apply" }).click();
	else await page.evaluate(() => window.cropper.setCrop({ ...window.cropper.getCrop()!, y: 43 }));
	await settle(page);
	const after = await snapshot(page);
	const sequence = fixture.endsWith("Sequence");
	const expected = sequence ? "a:imperative:800:43,a:imperative:800:43" : "a:imperative:600:120";
	verify(
		"command sequence",
		after,
		after.events.join() === expected && after.crop?.y === (sequence ? 43 : 120) && !!after.crop.flipX === sequence,
	);
}
async function overlap({ page, verify }: Context, fixture: SessionFixture) {
	const box = fixture.includes("Box");
	const target = box ? page.getByRole("slider", { name: "Top edge" }) : page.locator(viewport);
	await target.dispatchEvent("pointerdown", down);
	await target.dispatchEvent("pointermove", { ...down, clientY: 79 });
	await settle(page);
	const before = await snapshot(page);
	verify("active gesture", before, before.crop?.y === (box ? 39 : 77));
	const key = fixture.endsWith("Key");
	const reason = key ? "step-key" : fixture.endsWith("Load") ? "image-load" : box ? "drag" : "pinch";
	if (key) {
		await target.evaluate((el) => {
			el.addEventListener(
				"keydown",
				(event) => window.cropper.setCrop({ ...window.cropper.getCrop()!, y: 44 }, { reason: "step-key", event }),
				{ once: true },
			);
		});
		await target.press("F1");
	} else
		await page.evaluate<boolean, typeof reason>(
			(label) =>
				window.cropper.setCrop(
					{ x: 100, y: 44, width: 800, height: 480 },
					{ reason: label, event: new PointerEvent("pointermove", { pointerType: "mouse", pointerId: 7 }) },
				),
			reason,
		);

	await settle(page);
	await target.dispatchEvent("pointerup", { ...down, clientY: 79, buttons: 0 });
	await settle(page);
	const after = await snapshot(page);
	verify(
		"labelled command",
		after,
		after.events.join() === `a:${reason}:800:44` && after.crop?.y === 44 && after.crop.height === (key ? 501 : 480),
	);
}
async function reload({ page, verify }: Context, fixture: SessionFixture) {
	const key = fixture.endsWith("Key");
	const target = fixture.includes("Box") ? page.getByRole("slider", { name: "Top edge" }) : page.locator(viewport);
	await target.dispatchEvent("pointerdown", down);
	await target.dispatchEvent("pointermove", { ...down, clientY: 82 });
	await settle(page);
	if (key) await target.press("ArrowUp");
	await target.dispatchEvent("pointermove", { ...down, clientY: 79 });
	await settle(page);
	const before = await snapshot(page);
	verify("before reload", before, !!before.crop && before.crop.y !== 120 && before.events.length === (key ? 1 : 0));
	await target.dispatchEvent("pointerup", { ...down, buttons: 0, clientY: 79 });
	await page.locator("img").evaluate((img) => (img as HTMLImageElement).decode());
	await settle(page);
	const after = await snapshot(page);
	verify(
		"release source",
		after,
		after.events.join() === before.events.join() && after.crop?.y === 120 && after.crop.width === 600,
	);
}
async function changeLoad({ page, verify }: Context, fixture: SessionFixture) {
	const back = fixture.endsWith("Back");
	const sourceWidth = fixture.includes("Equal") ? 1000 : 1200;
	const width = fixture.includes("Box") ? sourceWidth * 0.8 : sourceWidth;
	const final = back ? width : fixture.includes("Box") ? 1120 : 1400;
	const source = back ? 1 : 2;
	await page.getByRole("button", { name: "Swap" }).click();
	await page.locator(`img[data-phase="${back ? 3 : 2}"]`).evaluate((image) => (image as HTMLImageElement).decode());
	await settle(page);
	const after = await snapshot(page);
	const box = fixture.includes("Box");
	const description = (id: number, full: number, size: number) =>
		[id, "image-load", (full - size) / 2, box ? 60 : 0, size, box ? 480 : 600, 0, false, false].join(":");
	const last = description(source, back ? sourceWidth : 1400, final);
	const expected = [`ask:${description(1, sourceWidth, width)}`, `ask:${last}`, `save:${last}`];
	verify(
		"active load",
		{ after, expected },
		after.events.join() === expected.join() &&
			after.crop?.width === final &&
			after.crop.height === (box ? 480 : 600) &&
			after.crop.x === ((back ? sourceWidth : 1400) - final) / 2 &&
			after.crop.y === (box ? 60 : 0),
	);
	return back ? 67 : 101;
}
async function declinedLoad({ page, verify }: Context, fixture: SessionFixture) {
	await page.evaluate(() => {
		window.cropEvents.length = 0;
	});
	await page.getByRole("button", { name: "Swap" }).click();
	await page.locator("img").evaluate((img) => (img as HTMLImageElement).decode());
	await settle(page);
	if (fixture.includes("Reenter")) {
		const toggle = page.getByRole("button", { name: "Toggle source" });
		await toggle.click();
		await settle(page);
		await toggle.click();
		await page.locator("img").evaluate((el) => (el as HTMLImageElement).decode());
		await settle(page);
	}
	const button = page.getByRole("button", { name: "Confirm" });
	verify("declined replacement", {}, await button.isDisabled());
	if (fixture.includes("Remount")) {
		await page.getByRole("button", { name: "Remount" }).click();
		await page.locator('img[data-revision="1"]').evaluate((img) => (img as HTMLImageElement).decode());
		await settle(page);
	}
	await page.getByRole("button", { name: "Apply" }).click();
	await settle(page);
	const after = await snapshot(page);
	const disabled = await button.isDisabled();
	await button.evaluate((el) => (el as HTMLButtonElement).click());
	await settle(page);
	const files = await page.evaluate(() => window.cropFiles.length);
	verify(
		"declined after ratio",
		{ after, disabled, files },
		disabled && files === 0 && after.events.join() === (fixture.includes("Reenter") ? "decline,decline" : ""),
	);
}
async function continuous({ page, verify }: Context, fixture: SessionFixture) {
	const button = page.getByRole("button", { name: "Apply" });
	const event = fixture.endsWith("Move") ? "pointermove" : fixture.endsWith("Scroll") ? "scroll" : "wheel";
	await button.dispatchEvent(event, { bubbles: true });
	await settle(page);
	const after = await snapshot(page);
	const nested = fixture.includes("Nested");
	const value = nested ? "600:120" : "800:43";
	const expected = `a:imperative:${value},a:imperative:${value}`;
	verify(
		"continuous commands",
		{ after, expected },
		after.events.join() === expected && after.crop?.y === (nested ? 120 : 43) && after.crop.flipX,
	);
}
async function batch({ page, verify }: Context, fixture: SessionFixture) {
	const target = fixture.includes("Box") ? page.getByRole("slider", { name: "Top edge" }) : page.locator(viewport);
	const button = page.getByRole("button", { name: "Apply" });
	const warnings: string[] = [];
	page.on("console", (entry) => {
		if (entry.text().includes("flushSync")) warnings.push(entry.text());
	});
	if (fixture.endsWith("BatchUp") || fixture.endsWith("BatchCapture")) {
		await target.dispatchEvent("pointerdown", down);
		await target.dispatchEvent("pointermove", { ...down, clientY: 79 });
		await settle(page);
		const before = await snapshot(page);
		verify("pending translation", before, before.crop?.y === (fixture.includes("Box") ? 39 : 77));
		await target.dispatchEvent("pointerup", { ...down, buttons: 0, clientY: 79 });
	} else if (fixture.endsWith("WheelEvent")) await button.dispatchEvent("wheel", { deltaY: -2 });
	else await button.click();
	await settle(page);
	const after = await snapshot(page);
	const flip = !fixture.endsWith("StopFlip");
	const expected = ["imperative:100:43:800:480:false"];
	if (flip) expected.push("imperative:100:43:800:480:true");
	const results = after.events.filter((value) => value.startsWith("result:"));
	const saves = after.events.filter((value) => !value.startsWith("result:"));
	verify(
		"ordered commands",
		{ after, expected, warnings },
		warnings.length === 0 &&
			results.join() === `result:true:${flip}` &&
			saves.join() === expected.join() &&
			after.crop?.x === 100 &&
			after.crop.y === 43 &&
			after.crop.flipX === flip &&
			after.crop.width === 800 &&
			after.crop.height === 480,
	);
}
export async function checkOrder(context: Context, fixture: SessionFixture) {
	if (fixture.includes("Batch")) {
		await batch(context, fixture);
		return 31;
	}
	if (fixture.includes("DuringLoad")) return changeLoad(context, fixture);
	if (fixture.endsWith("UndoRatio")) {
		await declinedLoad(context, fixture);
		return;
	}
	if (fixture.includes("Continuous")) {
		await continuous(context, fixture);
		return 31;
	}
	if (fixture.includes("Swap")) return replace(context, fixture);
	if (fixture.includes("Reload")) await reload(context, fixture);
	else if (fixture.includes("Label")) await overlap(context, fixture);
	else if (fixture.includes("Reject") || fixture.includes("Decline") || fixture.includes("Still"))
		await preserveZoom(context, fixture);
	else await runCommand(context, fixture);
	return 31;
}
