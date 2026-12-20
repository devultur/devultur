import { type FinalFixture, finalFixtures } from "../crop-final-fixtures";
import { settle } from "../server";
import type { Context } from "./context";
import { nativeScale } from "./crop-boundary";
import { down } from "./crop-commit";
import { checkExport, snapshot } from "./crop-lifecycle";

async function command(fixture: FinalFixture, page: Context["page"]) {
	const target = page.getByRole("slider", { name: fixture.includes("Frame") ? "Selection" : "Top edge" });
	if (
		fixture.endsWith("Cancelled") ||
		(fixture.endsWith("Back") && !fixture.endsWith("PlainBack")) ||
		fixture === "cropFinalFrameEdit"
	)
		await target.press("ArrowUp");
	if (fixture.endsWith("Same") || fixture.endsWith("Rejected"))
		await page.evaluate((change) => {
			const current = window.cropper.getCrop()!;
			window.cropper.setCrop({ ...current, x: change ? 75 : current.x });
		}, fixture.endsWith("Rejected"));
	if (fixture.endsWith("Rotate") || fixture.endsWith("Flip"))
		await page.getByText(fixture.endsWith("Rotate") ? "Rotate" : "Flip", { exact: true }).click();
	if (fixture.endsWith("Zoom"))
		await page.getByLabel("Zoom").evaluate((el) => {
			// Use the native setter so React observes the input rather than
			// treating the requested value as already synchronized.
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, "1.8");
			el.dispatchEvent(new Event("input", { bubbles: true }));
			el.dispatchEvent(new Event("change", { bubbles: true }));
		});
	if (fixture.endsWith("Wheel")) {
		await page
			.locator('[data-slot="image-cropper-viewport"]')
			.dispatchEvent("wheel", { deltaY: -30, clientX: 500, clientY: 300 });
		await page.waitForFunction(() => window.cropEvents.some((reason) => reason.startsWith("wheel:")));
	}
	await settle(page);
}
// Coordinates are in source pixels. The release and a later owner edit
// deliberately have different expected rows.
const outcomes: Record<FinalFixture, { clientY: number; row: number; command?: string }> = {
	cropFinalBoxRepeat: { clientY: 78, row: 30 },
	cropFinalBoxReturn: { clientY: 100, row: 64 },
	cropFinalBoxOrigin: { clientY: 70, row: 60 },
	cropFinalBoxPlainBack: { clientY: 100, row: 60 },
	cropFinalBoxMouse: { clientY: 79, row: 39 },
	cropFinalFrameMouse: { clientY: 79, row: 77 },
	cropFinalFrameContacts: { clientY: 79, row: 77 },
	cropFinalFrameOrigin: { clientY: 65, row: 60 },
	cropFinalBoxCancelled: { clientY: 79, row: 39 },
	cropFinalFrameCancelled: { clientY: 79, row: 77 },
	cropFinalBoxBack: { clientY: 100, row: 60 },
	cropFinalFrameBack: { clientY: 100, row: 60 },
	cropFinalBoxEdit: { clientY: 70, row: 30 },
	cropFinalFrameEdit: { clientY: 65, row: 88, command: "step-key" },
	cropFinalFrameStop: { clientY: 79, row: 77 },
	cropFinalFrameImmediate: { clientY: 79, row: 77 },
	cropFinalBoxRotate: { clientY: 70, row: 30, command: "rotate-press" },
	cropFinalBoxFlip: { clientY: 70, row: 30, command: "flip-press" },
	cropFinalBoxZoom: { clientY: 70, row: 30, command: "zoom-input" },
	cropFinalFrameWheel: { clientY: 65, row: 88, command: "wheel" },
	cropFinalBoxSame: { clientY: 70, row: 30 },
	cropFinalFrameRejected: { clientY: 65, row: 88 },
};
async function lastContact(context: Context) {
	const { page, open, verify } = context;
	for (const stop of [true, false]) {
		await open("cropFinalFrameContacts", 1100);
		await nativeScale(page, 1000);
		const viewport = page.locator('[data-slot="image-cropper-viewport"]');
		const first = { ...down, pointerType: "touch" };
		const second = { ...first, pointerId: 2, isPrimary: false, clientX: 545 };
		await viewport.dispatchEvent("pointerdown", first);
		await viewport.dispatchEvent("pointerdown", second);
		await viewport.dispatchEvent("pointerup", { ...first, buttons: 0 });
		const before = await snapshot(page);
		await viewport.dispatchEvent("pointermove", { ...second, clientY: 79 });
		await page.waitForFunction(() => window.cropper.getCrop()?.y === 77);
		await viewport.dispatchEvent("pointerup", { ...second, clientY: 79, buttons: 0, altKey: stop });
		await settle(page);
		const after = await snapshot(page);
		const active = await viewport.getAttribute("data-dragging");
		const expected = [stop ? "stop:2" : "bubble:2", "pointer:2", "drag:77:480"];
		verify(
			"last contact commits once",
			{ before, after, stop, active },
			active === null && before.events.length === 0 && after.events.join() === expected.join() && after.crop?.y === 77,
		);
		const file = await checkExport(context, 100);
		verify("contact pixel", file, file.topLeft.join() === "255,136,0,255");
	}
}
async function checkZoomFile({ page, verify }: Context) {
	await page.getByRole("button", { name: "Confirm" }).click();
	await page.waitForFunction(() => window.cropFiles.length > 0);
	const png = await page.evaluate(async () => {
		const image = await createImageBitmap(window.cropFiles[0]);
		try {
			const ctx = document.createElement("canvas").getContext("2d")!;
			ctx.drawImage(image, 0, 0);
			return { width: image.width, height: image.height, corner: [...ctx.getImageData(0, 0, 1, 1).data] };
		} finally {
			image.close();
		}
	});
	verify("slider PNG", png, png.width === 532 && png.height === 333 && png.corner.join() === "1,128,255,255");
}
function finalCheck(fixture: FinalFixture) {
	if (fixture === "cropFinalFrameContacts") return lastContact;
	return async (context: Context) => {
		const { open, page, verify } = context;
		const frame = fixture.includes("Frame");
		const mouse = fixture.endsWith("Mouse");
		const edit = fixture.endsWith("Edit");
		const { clientY: finalY, row: y, command: reason } = outcomes[fixture];
		const stopped = fixture.endsWith("Stop") || fixture.endsWith("Immediate");
		const variants = edit ? ["batched", "sync"] : reason ? ["move", "idle"] : ["move"];
		for (const variant of variants) {
			await open(fixture, 1100);
			await nativeScale(page, 1000);
			const target = frame
				? page.locator('[data-slot="image-cropper-viewport"]')
				: page.getByRole("slider", { name: "Top edge" });
			await target.dispatchEvent("pointerdown", down);
			await target.dispatchEvent("pointermove", { ...down, clientY: 79 });
			if (fixture.endsWith("Origin")) await settle(page);
			else await page.waitForFunction(() => window.cropper.getCrop()?.y !== 60);
			await command(fixture, page);
			const before = await snapshot(page);
			if (fixture === "cropFinalBoxZoom")
				verify(
					"slider geometry",
					before,
					before.crop?.x === 234 &&
						before.crop.y === 123 &&
						before.crop.width === 532 &&
						before.crop.height === 333 &&
						before.events.join() === "zoom-input:123:333",
				);
			verify(
				"only accepted commands",
				before,
				reason
					? before.events.length === 1 && before.events[0]?.startsWith(`${reason}:`) === true
					: before.events.length === 0,
			);
			if (variant === "idle") {
				await target.dispatchEvent("pointerup", { ...down, clientY: 79, buttons: 0 });
				await settle(page);
				const idle = await snapshot(page);
				verify(
					"command saved once",
					{ before, idle },
					idle.events.join() === before.events.join() && idle.crop?.y === before.crop?.y,
				);
				if (fixture === "cropFinalBoxZoom") await checkZoomFile(context);
				continue;
			}
			await target.evaluate(
				(node, args) => {
					const { input, edit, sync, stopped } = args;
					if (input.clientY !== 79) node.dispatchEvent(new PointerEvent("pointermove", input));
					node.dispatchEvent(new PointerEvent("pointerup", { ...input, buttons: 0 }));
					if (args.mouse) node.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
					if (edit) window.editAfterRelease(sync);
					if (stopped) node.dispatchEvent(new PointerEvent("pointermove", { ...input, clientY: 110, buttons: 0 }));
				},
				{ input: { ...down, clientY: finalY, bubbles: true }, mouse, edit, sync: variant === "sync", stopped },
			);
			await settle(page);
			const after = await snapshot(page);
			const stillDragging = await page.locator("[data-dragging]").count();
			const expected = y === 60 ? before.events : [...before.events, `drag:${y}:${frame ? 480 : 540 - y}`];
			if (mouse) expected.push("edit");
			const row = edit || mouse ? 44 : y;
			verify(
				"released selection",
				{ before, after, stillDragging, expected, row },
				stillDragging === 0 && after.crop?.y === row && after.events.join() === expected.join(),
			);
			const file = await checkExport(context, 100, frame ? 480 : 540 - row);
			const pixels: Record<number, string> = {
				30: "255,0,255,255",
				39: "1,2,3,255",
				44: "0,255,0,255",
				60: "4,5,6,255",
				64: "238,0,255,255",
				77: "255,136,0,255",
				88: "7,8,9,255",
			};
			verify("released pixel", file, file.topLeft.join() === pixels[row]);
		}
	};
}
export const finalChecks = Object.fromEntries(
	(Object.keys(finalFixtures) as FinalFixture[]).map((fixture) => [fixture, { run: finalCheck(fixture) }]),
);
