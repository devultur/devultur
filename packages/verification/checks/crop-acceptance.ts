import type { SessionFixture } from "../crop-session-fixtures";
import { settle } from "../server";
import type { Context } from "./context";
import { down } from "./crop-commit";
import { snapshot } from "./crop-lifecycle";
import { finishZoom, zoom } from "./crop-order";

async function retain(context: Context, fixture: SessionFixture) {
	const { page, verify } = context;
	const wheel = fixture.includes("Wheel");
	const target = page.locator('[data-slot="image-cropper-viewport"]');
	const labelled = fixture.endsWith("Label");
	const pinch = fixture.includes("Pinch");
	const first = { ...down, pointerType: "touch", pointerId: 1 };
	const second = { ...first, pointerId: 2, isPrimary: false, clientX: 545 };
	if (!labelled) await target.dispatchEvent("pointerdown", first);
	if (pinch) await target.dispatchEvent("pointerdown", second);
	if (fixture.endsWith("Arrow")) await page.getByRole("slider", { name: "Selection" }).press("ArrowUp");
	if (fixture.endsWith("Flip")) await page.evaluate(() => window.cropper.flip());
	await settle(page);
	const before = await snapshot(page);
	await zoom(context, wheel);
	const accepted = await snapshot(page);
	verify(
		"zoom before rejection",
		accepted,
		!!accepted.crop && accepted.crop.width === (wheel ? 593 : 556) && accepted.events.join() === before.events.join(),
	);
	if (labelled)
		await page.evaluate(
			(wheel) =>
				window.cropper.setCrop({ x: 200, y: 120, width: 600, height: 360 }, { reason: wheel ? "zoom-input" : "wheel" }),
			wheel,
		);
	if (pinch || fixture.endsWith("Pan"))
		await target.dispatchEvent("pointermove", pinch ? { ...second, clientX: 580 } : { ...first, clientY: 78 });
	await settle(page);
	if (fixture.endsWith("Cancel")) await page.keyboard.press("Escape");
	else if (!labelled) await target.dispatchEvent("pointerup", { ...first, buttons: 0 });
	await settle(page);
	const released = await snapshot(page);
	await finishZoom(context, wheel);
	const after = await snapshot(page);
	const expected = [
		...before.events,
		`a:${wheel ? "wheel" : "zoom-input"}:${accepted.crop?.width}:${accepted.crop?.y}`,
	];
	verify(
		"retained series",
		{ accepted, released, after, expected },
		released.events.join() === before.events.join() &&
			after.events.join() === expected.join() &&
			JSON.stringify(after.crop) === JSON.stringify(accepted.crop),
	);
}
async function effect({ page, verify }: Context, fixture: SessionFixture) {
	const warnings: string[] = [];
	page.on("console", (entry) => {
		if (entry.text().includes("flushSync")) warnings.push(entry.text());
	});
	const button = page.getByRole("button", { name: "Apply" });
	if (fixture.includes("SyncWheel")) await button.dispatchEvent("wheel", { deltaY: 1 });
	else if (fixture.includes("SyncPointer")) await button.dispatchEvent("pointermove", down);
	else await button.click();
	await settle(page);
	const after = await snapshot(page);
	const expected = fixture.endsWith("Layout") ? "a:imperative:500:144" : "a:imperative:800:32";
	verify("synchronous effect", { warnings, after }, warnings.length === 0 && after.events.join() === expected);
}
async function limit({ page, verify }: Context, fixture: SessionFixture) {
	const right = fixture.endsWith("Right");
	const edge = page.getByRole("slider", { name: "Boundary" });
	const key = right ? "ArrowLeft" : "ArrowUp";
	const square = fixture.includes("Square");
	if (square) {
		await page.evaluate(() => window.cropper.setCrop({ x: 100, y: 60, width: 480, height: 480 }));
		await settle(page);
		for (let i = 0; i < 12; i++) await edge.press("+");
	} else {
		await edge.press(`Shift+${key}`);
		await page.evaluate(() => window.cropper.setZoom(3));
	}
	await settle(page);
	const before = await snapshot(page);
	const range = await edge.evaluate((el) =>
		["aria-valuenow", "aria-valuemin"].map((key) => Number(el.getAttribute(key))),
	);
	await edge.press(key);
	await settle(page);
	const after = await snapshot(page);
	const size = right ? before.crop?.width : before.crop?.height;
	verify(
		"zoom boundary",
		{ before, range, after },
		size === (square ? 100 : right ? 333 : 200) &&
			range[0] === size &&
			range[1] === size &&
			JSON.stringify(after.crop) === JSON.stringify(before.crop),
	);
}
async function empty({ page, verify }: Context) {
	const swap = page.getByRole("button", { name: "Swap" });
	await swap.click();
	await page.waitForFunction(() => window.cropEvents.includes("cancel"));
	await settle(page);
	const unusable = await page
		.getByRole("slider")
		.evaluateAll((els) => els.filter((el) => (el as HTMLElement).tabIndex >= 0 && !el.hasAttribute("disabled")).length);
	const disabled = await page.getByRole("button", { name: "Confirm" }).isDisabled();
	await swap.click();
	await page.locator("img").evaluate((img) => (img as HTMLImageElement).decode());
	await settle(page);
	const recovered = await page.getByRole("slider", { name: "Selection" }).evaluate((el) => el.tabIndex === 0);
	verify("empty focus", { unusable, disabled, recovered }, unusable === 0 && disabled && recovered);
}
export async function acceptance(context: Context, fixture: SessionFixture) {
	if (fixture.includes("Empty")) await empty(context);
	else if (fixture.includes("Limit")) await limit(context, fixture);
	else if (fixture.includes("Sync")) await effect(context, fixture);
	else await retain(context, fixture);
	return true;
}
