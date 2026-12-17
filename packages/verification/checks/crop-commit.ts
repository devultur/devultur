import type { OwnerFixture, RenderFixture } from "../fixtures";
import { settle } from "../server";
import type { Context } from "./context";
import { nativeScale } from "./crop-boundary";
import { checkExport, snapshot } from "./crop-lifecycle";

export const down = {
	pointerId: 7,
	pointerType: "mouse",
	isPrimary: true,
	button: 0,
	buttons: 1,
	clientX: 500,
	clientY: 100,
};

// These gestures start with a 480px-tall crop. A pair of animation frames
// can elapse before a controlled owner renders the resize. Wait for the
// transition, leaving the exact coordinates to the check's assertions.
export async function waitForTopResize(page: Context["page"]) {
	await page.waitForFunction(() => {
		const crop = window.cropper.getCrop();
		return crop != null && crop.height !== 480;
	});
}

async function openReplacement({ open, page }: Context, reject = false) {
	await open(reject ? "cropRejectOnce" : "cropSmallerOrigin", 1100);
	await page.getByRole("button", { name: "Replace photo" }).click();
	await page.waitForFunction(() => document.querySelector("img")?.naturalWidth === 880);
	await nativeScale(page, 880);
}

async function interleavedResize({ page, open, verify }: Context) {
	await open("cropHandleAncestorParallel", 1100);
	await nativeScale(page, 1000);
	const top = page.getByRole("slider", { name: "Top edge" });
	await top.dispatchEvent("pointerdown", down);
	// Deliver the key between the threshold crossing and the first animation frame.
	await top.evaluate((node, down) => {
		const start = { ...down, bubbles: true, clientX: 470 };
		const end = { ...start, clientX: 455, clientY: 99 };
		node.dispatchEvent(new PointerEvent("pointermove", start));
		node.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }));
		node.dispatchEvent(new PointerEvent("pointermove", end));
		node.dispatchEvent(new PointerEvent("pointerup", { ...end, buttons: 0 }));
	}, down);
	await settle(page);
	const result = await snapshot(page);
	verify(
		"interleaved commit",
		result,
		result.crop?.x === 100 &&
			result.crop.y === 59 &&
			result.crop.height === 481 &&
			result.events.join() === "commit:100,commit:120,commit:120,commit:100",
	);
	await checkExport({ page, verify }, 100, 481);
}

async function rejectOnce(context: Context) {
	const { page, verify } = context;
	await openReplacement(context, true);
	const top = page.getByRole("slider", { name: "Top edge" });
	await top.dispatchEvent("pointerdown", down);
	await top.dispatchEvent("pointermove", { ...down, clientY: 140 });
	await settle(page);
	const preview = await snapshot(page);
	verify("resized preview", preview, preview.crop?.x === 133);
	await top.dispatchEvent("pointermove", down);
	await settle(page);
	await top.dispatchEvent("pointerup", { ...down, buttons: 0 });
	await settle(page);
	const result = await snapshot(page);
	verify(
		"single rejection",
		result,
		result.events.join() === "commit:100,commit:40,reject,commit:133" &&
			JSON.stringify(result.crop) === JSON.stringify(preview.crop),
	);
	await checkExport(context, 133, preview.crop!.height, preview.crop!.width);
}

async function cancelAtAccepted(context: Context) {
	const { page, verify } = context;
	for (const end of ["Escape", "pointercancel"]) {
		await openReplacement(context);
		const selection = page.getByRole("slider", { name: "Crop" });
		await selection.dispatchEvent("pointerdown", down);
		await selection.dispatchEvent("pointermove", { ...down, clientX: 440 });
		await settle(page);
		if (end === "Escape") await page.keyboard.press("Escape");
		else await selection.dispatchEvent("pointercancel", { ...down, clientX: 440, buttons: 0 });
		await settle(page);
		const result = await snapshot(page);
		verify(
			"cancel at accepted crop",
			{ end, result },
			result.crop?.x === 40 && result.events.join() === "commit:100,commit:40",
		);
		await checkExport(context, 40);
	}
}

async function keyedReturn(context: Context) {
	const { page, verify } = context;
	await openReplacement(context);
	const top = page.getByRole("slider", { name: "Top edge" });
	await top.dispatchEvent("pointerdown", down);
	await top.dispatchEvent("pointermove", { ...down, clientY: 82 });
	await waitForTopResize(page);
	await top.press("ArrowDown");
	await settle(page);
	const keyed = await snapshot(page);
	verify("committed key", keyed, keyed.crop?.x === 121 && keyed.crop.width === 758 && keyed.crop.height === 455);
	await top.dispatchEvent("pointermove", { ...down, clientY: 92 });
	await settle(page);
	await top.dispatchEvent("pointermove", down);
	await settle(page);
	await top.dispatchEvent("pointerup", { ...down, buttons: 0 });
	await settle(page);
	const result = await snapshot(page);
	verify(
		"keyed clamped return",
		result,
		JSON.stringify(result.crop) === JSON.stringify(keyed.crop) &&
			result.events.join() === "commit:100,commit:40,commit:121",
	);
	await checkExport(context, 121, 455, 758);
}

type ResizeFixture =
	| "cropCloseOnRelease"
	| "cropOuterClose"
	| "cropPendingSave"
	| "cropAncestorUnmountedHandle"
	| "cropRenderUnmountedHandle"
	| "cropViewportUnmountedHandle"
	| "cropCaptureCloseWithBubble"
	| "cropStoppedRelease"
	| "cropPhotoOnRelease"
	| RenderFixture
	| OwnerFixture
	| "cropOpenRelease"
	| "cropStoppedOpen"
	| "cropCaptureRelease"
	| "cropUnmountedHandle"
	| "cropReplacedRoot"
	| "cropPressCapture"
	| "cropPressHandler"
	| "cropAncestorOwner"
	| "cropRenderOwner"
	| "cropLateOwner"
	| "cropHandoffOwner"
	| "cropDelayedRoot"
	| "cropBatchedOwner"
	| "cropDuringRelease"
	| "cropReleaseControlled"
	| "cropControlledRestore"
	| "cropRelease";

export const pressToResize = async ({ page, open }: Context, fixture: ResizeFixture, pointer = down) => {
	await open(fixture, 1100);
	if (fixture === "cropDelayedRoot") {
		await page.getByRole("button", { name: "Mount editor" }).click();
		await page.waitForFunction(() => window.cropper.getCrop() !== null);
	}
	await nativeScale(page, 1000);
	const top =
		fixture === "cropInsideClonedLabel" || fixture === "cropThemeTyped"
			? page.getByRole("slider")
			: page.getByRole("slider", { name: "Top edge" });
	await top.dispatchEvent("pointerdown", pointer);
	await top.dispatchEvent("pointermove", { ...pointer, clientY: 82 });
	await waitForTopResize(page);
	await top.press("ArrowUp");
	await settle(page);
	return top;
};

async function latestEdit(context: Context) {
	const { page, verify } = context;
	for (const action of ["+", "r", "setCrop"]) {
		const top = await pressToResize(context, "cropRelease");
		if (action === "setCrop")
			await page.evaluate(() => window.cropper.setCrop({ ...window.cropper.getCrop()!, x: 75 }));
		else await top.press(action);
		await settle(page);
		const edit = await snapshot(page);
		verify(
			"subsequent edit",
			{ action, edit },
			edit.events.at(-2) === "step-key:41:499" && !edit.events.at(-1)?.startsWith("step-key:"),
		);
		await top.dispatchEvent("pointerup", { ...down, clientY: 82, buttons: 0 });
		await settle(page);
		const result = await snapshot(page);
		verify(
			"one save per edit",
			{ action, result },
			result.events.join() === edit.events.join() && JSON.stringify(result.crop) === JSON.stringify(edit.crop),
		);
	}
}

async function releaseSource(context: Context) {
	const { page, open, verify } = context;
	const top = await pressToResize(context, "cropRelease");
	await top.dispatchEvent("pointermove", { ...down, clientY: 70 });
	await top.dispatchEvent("pointerup", { ...down, clientY: 70, buttons: 0 });
	await settle(page);
	const synthetic = await snapshot(page);
	verify("synthetic release", synthetic, synthetic.events.slice(-2).join() === "drag:30:510,source:programmatic");

	// The SDK can classify browser automation as virtual input. Compare
	// against a drag committed by the SDK itself in the same engine.
	async function drag(withKey: boolean) {
		await open("cropRelease", 1100);
		await nativeScale(page, 1000);
		const box = await top.boundingBox();
		if (!box) throw Error("Missing top handle");
		const x = box.x + box.width / 2;
		const y = box.y + box.height / 2;
		await page.mouse.move(x, y);
		await page.mouse.down();
		await page.mouse.move(x, y - 18);
		await waitForTopResize(page);
		if (withKey) await top.press("ArrowUp");
		await settle(page);
		await page.mouse.move(x, y - 30);
		await page.mouse.up();
		await settle(page);
		return snapshot(page);
	}
	const original = await drag(false);
	const interrupted = await drag(true);
	const source = original.events.at(-1);
	verify(
		"mouse release",
		{ original, interrupted },
		(source === "source:mouse" || source === "source:virtual") &&
			original.events.at(-2) === "drag:30:510" &&
			interrupted.events.slice(-3).join() === `step-key:41:499,drag:30:510,${source}`,
	);
}

async function nextPress(context: Context, override: boolean) {
	const { page, verify } = context;
	for (const end of override ? ["reset", "replace"] : ["Escape", "blur", "pointercancel"]) {
		const top = await pressToResize(context, override ? "cropBatchedOwner" : "cropReleaseControlled");
		await top.dispatchEvent("pointermove", { ...down, clientY: 95 });
		await settle(page);
		const before = await snapshot(page);
		verify("previous preview", before, before.crop?.y === 55 && before.events.at(-1) === "step-key:41:499");
		const clientY = end === "reset" ? 72 : end === "replace" ? 71 : 79;
		await top.evaluate(
			(node, { pointer, clientY }) => {
				const input = { ...pointer, bubbles: true };
				node.dispatchEvent(new PointerEvent("pointermove", { ...input, clientY }));
				node.dispatchEvent(new PointerEvent("pointerup", { ...input, clientY, buttons: 0 }));
				node.dispatchEvent(new PointerEvent("pointerdown", input));
			},
			{ pointer: down, clientY },
		);
		await settle(page);
		if (!override) {
			await top.dispatchEvent("pointermove", { ...down, clientY: 80 });
			await settle(page);
			const moved = await snapshot(page);
			verify("new gesture moved", moved, moved.crop?.y !== 39);
		}
		if (end === "Escape") await page.keyboard.press("Escape");
		else if (end === "blur") await page.evaluate(() => window.dispatchEvent(new Event("blur")));
		else await top.dispatchEvent("pointercancel", { ...down, buttons: 0 });
		await settle(page);
		const result = await snapshot(page);
		const y = end === "reset" ? 41 : end === "replace" ? 44 : 39;
		const changes = end === "reset" ? ["reset"] : end === "replace" ? ["replaced", "drag:44:496"] : ["drag:39:501"];
		verify(
			override ? "owner before next press" : "next press origin",
			{ end, result },
			result.crop?.y === y && result.events.join() === [...before.events, ...changes].join(),
		);
		await checkExport(context, 100, 540 - y);
	}
}

export const commitChecks = {
	cropNextPressOverride: { run: (context: Context) => nextPress(context, true) },
	cropNextPressOrigin: { run: (context: Context) => nextPress(context, false) },
	cropReleaseSource: { run: releaseSource },
	cropLatestEdit: { run: latestEdit },
	cropInterleavedKey: { run: interleavedResize },
	cropRejectOnce: { run: rejectOnce },
	cropCancelAtAccepted: { run: cancelAtAccepted },
	cropKeyedReturn: { run: keyedReturn },
};
