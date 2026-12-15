import { settle } from "../server";
import type { Context } from "./context";
import { down, pressToResize } from "./crop-commit";
import { checkExport, snapshot } from "./crop-lifecycle";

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

async function controlledRelease(context: Context, inFrame = false) {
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
			async (node, { pointer, inFrame }) => {
				node.dispatchEvent(new PointerEvent("pointermove", pointer));
				if (inFrame) await new Promise(requestAnimationFrame);
				node.dispatchEvent(new PointerEvent("pointerup", { ...pointer, buttons: 0 }));
			},
			{ pointer: { ...down, clientY, bubbles: true }, inFrame },
		);
		await settle(page);
		const result = await snapshot(page);
		const expected = clientY === 81 ? preview.events : [...preview.events, "drag:39:501"];
		verify(
			inFrame ? "frame release" : "controlled release",
			{ clientY, result },
			result.events.join() === expected.join() &&
				result.crop?.y === clientY - 40 &&
				result.crop.height === 580 - clientY,
		);
		await checkExport(context, 100, 580 - clientY);
	}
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

async function batchedOwner(context: Context) {
	const { page, verify } = context;
	for (const clientY of [69, 71]) {
		const top = await pressToResize(context, "cropDuringRelease");
		await top.dispatchEvent("pointermove", { ...down, clientY: 95 });
		await settle(page);
		const preview = await snapshot(page);
		verify("batched preview", preview, preview.crop?.y === 55 && preview.crop.height === 485);
		await top.evaluate(
			(node, input) => {
				node.dispatchEvent(new PointerEvent("pointermove", input));
				node.dispatchEvent(new PointerEvent("pointerup", { ...input, buttons: 0 }));
			},
			{ ...down, clientY, bubbles: true },
		);
		await settle(page);
		const result = await snapshot(page);
		const decision = clientY === 69 ? "cancelled" : "replaced";
		verify(
			"batched owner",
			result,
			result.crop?.y === 44 &&
				result.crop.height === 496 &&
				result.events.join() === [...preview.events, decision, "drag:44:496"].join(),
		);
		await checkExport(context, 100, 496);
	}
}

export const controlledChecks = {
	cropDuringRelease: { run: duringRelease },
	cropControlledRestore: { run: controlledRestore },
	cropControlledRelease: { run: controlledRelease },
	cropFrameRelease: { run: (context: Context) => controlledRelease(context, true) },
	cropBatchedOwner: { run: batchedOwner },
};
