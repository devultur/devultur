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
		const top = await pressToResize(context, "cropBatchedOwner");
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

async function pendingSave(context: Context) {
	const { page, verify } = context;
	for (const moved of [false, true]) {
		const top = await pressToResize(context, "cropPendingSave");
		const before = await snapshot(page);
		verify("save pending", before, before.events.at(-1) === "step-key:41:499");
		const clientY = moved ? 95 : 82;
		if (moved) await top.dispatchEvent("pointermove", { ...down, clientY });
		await settle(page);
		await top.dispatchEvent("pointerup", { ...down, clientY, buttons: 0 });
		await settle(page);
		const released = await snapshot(page);
		const expected = moved ? [...before.events, "drag:55:485"] : before.events;
		verify(
			"released before save",
			released,
			released.crop?.y === (moved ? 55 : 41) && released.events.join() === expected.join(),
		);
		await checkExport(context, 100, moved ? 485 : 499);
		await page.getByRole("button", { name: "Later crop" }).click();
		await page.getByRole("button", { name: "Finish save" }).click();
		await page.waitForFunction(() => window.cropEvents.includes("saved"));
		await settle(page);
		const after = await snapshot(page);
		verify(
			"no late commit",
			after,
			after.crop?.y === 20 && after.events.join() === [...expected, "export", "saved"].join(),
		);
	}
}

async function closeOnRelease(context: Context) {
	const { page, verify } = context;
	for (const clientX of [500, 501]) {
		const top = await pressToResize(context, "cropCloseOnRelease");
		await top.dispatchEvent("pointermove", { ...down, clientY: 95 });
		await settle(page);
		const preview = await snapshot(page);
		verify("preview before closing", preview, preview.crop?.y === 55 && preview.events.at(-1) === "step-key:41:499");
		await top.dispatchEvent("pointerup", { ...down, clientX, clientY: 95, buttons: 0 });
		await page.getByText("Unmounted").waitFor();
		await settle(page);
		const events = await page.evaluate(() => window.cropEvents);
		verify("saved on close", { clientX, events }, events.join() === [...preview.events, "drag:55:485"].join());
	}
}

async function nextGesture(context: Context) {
	const { page, verify } = context;
	const top = await pressToResize(context, "cropPendingSave");
	await top.dispatchEvent("pointermove", { ...down, clientY: 95 });
	await settle(page);
	const preview = await snapshot(page);
	verify("first selection", preview, preview.crop?.y === 55 && preview.events.at(-1) === "step-key:41:499");
	await top.evaluate((node, pointer) => {
		const input = { ...pointer, bubbles: true };
		node.dispatchEvent(new PointerEvent("pointerup", { ...input, clientY: 95, buttons: 0 }));
		node.dispatchEvent(new PointerEvent("pointerdown", input));
		node.dispatchEvent(new PointerEvent("pointermove", { ...input, clientY: 80 }));
		node.dispatchEvent(new PointerEvent("pointercancel", { ...input, buttons: 0 }));
	}, down);
	await settle(page);
	const after = await snapshot(page);
	verify(
		"saved before next gesture",
		after,
		after.crop?.y === 55 && after.events.join() === [...preview.events, "drag:55:485"].join(),
	);
	await checkExport(context, 100, 485);
}

async function releaseHandoff(context: Context) {
	const { page, verify } = context;
	for (const end of ["close", "outer", "press", "Escape", "blur"]) {
		for (const clientY of [79, 81]) {
			const top = await pressToResize(
				context,
				end === "close" ? "cropCloseOnRelease" : end === "outer" ? "cropOuterClose" : "cropPendingSave",
			);
			if (end !== "press") await top.dispatchEvent("pointermove", { ...down, clientY: 95 });
			await settle(page);
			const before = await snapshot(page);
			verify(
				"before handoff",
				before,
				before.crop?.y === (end === "press" ? 41 : 55) && before.events.at(-1) === "step-key:41:499",
			);
			await top.evaluate(
				(node, { pointer, end, clientY }) => {
					const input = { ...pointer, bubbles: true };
					node.dispatchEvent(new PointerEvent("pointermove", { ...input, clientY }));
					node.dispatchEvent(new PointerEvent("pointerup", { ...input, clientY, buttons: 0 }));
					if (end === "close" || end === "outer") return;
					node.dispatchEvent(new PointerEvent("pointerdown", input));
					if (end === "press") {
						node.dispatchEvent(new PointerEvent("pointercancel", { ...input, buttons: 0 }));
						return;
					}
					node.dispatchEvent(new PointerEvent("pointermove", { ...input, clientY: 80 }));
					if (end === "Escape")
						node.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
					else window.dispatchEvent(new Event("blur"));
					node.dispatchEvent(new PointerEvent("pointerup", { ...input, buttons: 0 }));
				},
				{ pointer: down, end, clientY },
			);
			await settle(page);
			const expected = clientY === 79 ? [...before.events, "drag:39:501"] : before.events;
			const y = clientY - 40;
			if (end === "close" || end === "outer") {
				const parent = await page.getByText("Unmounted").getAttribute("data-crop-y");
				const events = await page.evaluate(() => window.cropEvents);
				verify("closed final proposal", { parent, events }, parent === String(y) && events.join() === expected.join());
				continue;
			}
			const after = await snapshot(page);
			verify(`handoff ${end}`, { before, after }, after.crop?.y === y && after.events.join() === expected.join());
			await checkExport(context, 100, 540 - y);
		}
	}
}

async function otherPointer(context: Context) {
	const { page, verify } = context;
	for (const pointerType of ["touch", "pen"]) {
		const top = await pressToResize(context, "cropCloseOnRelease");
		await top.dispatchEvent("pointermove", { ...down, clientY: 95 });
		await settle(page);
		const preview = await snapshot(page);
		verify("mouse owns resize", preview, preview.crop?.y === 55 && preview.events.at(-1) === "step-key:41:499");
		const contact = { ...down, pointerType, pointerId: 2 };
		await top.dispatchEvent("pointerdown", contact);
		await top.dispatchEvent("pointermove", { ...contact, clientY: 62 });
		await top.dispatchEvent("pointerup", { ...contact, buttons: 0 });
		await page.getByText("Unmounted").waitFor();
		await settle(page);
		const y = await page.getByText("Unmounted").getAttribute("data-crop-y");
		const events = await page.evaluate(() => window.cropEvents);
		verify(
			"foreign release",
			{ pointerType, y, events },
			y === "60" && events.join() === [...preview.events, `up:${pointerType}:2`].join(),
		);
	}
}

export const controlledChecks = {
	cropOtherPointer: { run: otherPointer },
	cropReleaseHandoff: { run: releaseHandoff },
	cropCloseOnRelease: { run: closeOnRelease },
	cropNextGesture: { run: nextGesture },
	cropPendingSave: { run: pendingSave },
	cropDuringRelease: { run: duringRelease },
	cropControlledRestore: { run: controlledRestore },
	cropControlledRelease: { run: controlledRelease },
	cropFrameRelease: { run: (context: Context) => controlledRelease(context, true) },
	cropBatchedOwner: { run: batchedOwner },
};
