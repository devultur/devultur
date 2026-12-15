import { settle } from "../server";
import type { Context } from "./context";
import { nativeScale } from "./crop-boundary";
import { checkExport, snapshot } from "./crop-lifecycle";

const down = { pointerId: 7, pointerType: "mouse", isPrimary: true, button: 0, buttons: 1, clientX: 500, clientY: 100 };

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
	await settle(page);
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

const pressToResize = async (
	{ page, open }: Context,
	fixture: "cropDuringRelease" | "cropReleaseControlled" | "cropControlledRestore" | "cropRelease",
) => {
	await open(fixture, 1100);
	await nativeScale(page, 1000);
	const top = page.getByRole("slider", { name: "Top edge" });
	await top.dispatchEvent("pointerdown", down);
	await top.dispatchEvent("pointermove", { ...down, clientY: 82 });
	await settle(page);
	await top.press("ArrowUp");
	await settle(page);
	return top;
};

async function controlledRestore(context: Context) {
	const { page, verify } = context;
	const top = await pressToResize(context, "cropControlledRestore");
	await top.dispatchEvent("pointermove", { ...down, clientY: 95 });
	await settle(page);
	const preview = await snapshot(page);
	verify(
		"discardable preview",
		preview,
		preview.crop?.y === 55 && preview.crop.height === 485 && preview.events.at(-1) === "step-key:41:499",
	);
	await top.dispatchEvent("pointermove", { ...down, clientY: 70 });
	await settle(page);
	const restored = await snapshot(page);
	verify(
		"owner restored",
		restored,
		restored.crop?.y === 41 && restored.crop.height === 499 && restored.events.at(-1) === "restored",
	);
	await top.dispatchEvent("pointerup", { ...down, clientY: 70, buttons: 0 });
	await settle(page);
	const result = await snapshot(page);
	verify(
		"discarded preview",
		{ restored, result },
		JSON.stringify(result.crop) === JSON.stringify(restored.crop) && result.events.join() === restored.events.join(),
	);
	await checkExport(context, 100, 499);
}

async function controlledRelease(context: Context) {
	const { page, verify } = context;
	for (const clientY of [81, 79]) {
		const top = await pressToResize(context, "cropReleaseControlled");
		await top.dispatchEvent("pointermove", { ...down, clientY: 95 });
		await settle(page);
		const preview = await snapshot(page);
		verify(
			"controlled preview",
			preview,
			preview.crop?.y === 55 && preview.crop.height === 485 && preview.events.at(-1) === "step-key:41:499",
		);
		await top.evaluate(
			(node, pointer) => {
				node.dispatchEvent(new PointerEvent("pointermove", pointer));
				node.dispatchEvent(new PointerEvent("pointerup", { ...pointer, buttons: 0 }));
			},
			{ ...down, clientY, bubbles: true },
		);
		await settle(page);
		const result = await snapshot(page);
		const expected = clientY === 81 ? preview.events : [...preview.events, "drag:39:501"];
		verify(
			"controlled release",
			{ clientY, result },
			result.events.join() === expected.join() &&
				result.crop?.y === clientY - 40 &&
				result.crop.height === 580 - clientY,
		);
		await checkExport(context, 100, 580 - clientY);
	}
}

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
		await settle(page);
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

async function duringRelease(context: Context) {
	const { page, verify } = context;
	for (const change of [true, false]) {
		const top = await pressToResize(context, "cropDuringRelease");
		await top.dispatchEvent("pointermove", { ...down, clientY: 95 });
		await settle(page);
		const preview = await snapshot(page);
		verify("pending preview", preview, preview.crop?.y === 55 && preview.crop.height === 485);
		await top.evaluate(
			(node, { pointer, change }) => {
				const input = { ...pointer, bubbles: true, clientY: change ? 70 : 77 };
				if (change) node.dispatchEvent(new PointerEvent("pointermove", input));
				node.dispatchEvent(new PointerEvent("pointerup", { ...input, buttons: 0 }));
			},
			{ pointer: down, change },
		);
		await settle(page);
		const result = await snapshot(page);
		const expected = change ? ["owner-change"] : ["owner-up", "drag:44:496"];
		const height = change ? 499 : 496;
		verify(
			"owner during release",
			result,
			result.crop?.y === 540 - height &&
				result.crop.height === height &&
				result.events.join() === [...preview.events, ...expected].join(),
		);
		await checkExport(context, 100, height);
	}
}

export const commitChecks = {
	cropDuringRelease: { run: duringRelease },
	cropReleaseSource: { run: releaseSource },
	cropControlledRestore: { run: controlledRestore },
	cropControlledRelease: { run: controlledRelease },
	cropLatestEdit: { run: latestEdit },
	cropInterleavedKey: { run: interleavedResize },
	cropRejectOnce: { run: rejectOnce },
	cropCancelAtAccepted: { run: cancelAtAccepted },
	cropKeyedReturn: { run: keyedReturn },
};
