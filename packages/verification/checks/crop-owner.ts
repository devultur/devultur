import { settle } from "../server";
import type { Context } from "./context";
import { down, pressToResize } from "./crop-commit";
import { checkExport, snapshot } from "./crop-lifecycle";

const variants = [true, false].flatMap((preview) => [false, true].map((stop) => ({ preview, stop })));

function ownerEdit(
	fixture:
		| "cropRetiredHandler"
		| "cropKeyedHandler"
		| "cropAncestorEdit"
		| "cropViewportEdit"
		| "cropHandleEdit"
		| "cropCaptureSwap"
		| "cropCaptureRemove",
) {
	const replacesTarget = fixture === "cropCaptureSwap" || fixture === "cropCaptureRemove";
	const retired = fixture === "cropRetiredHandler";
	const capture = replacesTarget || retired || fixture === "cropKeyedHandler";
	return async (context: Context) => {
		const { page, verify } = context;
		for (const { preview, stop } of variants) {
			const edge = await pressToResize(context, fixture);
			const before = await snapshot(page);
			verify("keyboard before owner", before, before.crop?.y === 41 && before.events.join() === "step-key:41:499");
			if (preview) {
				await edge.dispatchEvent("pointermove", { ...down, clientY: 79 });
				await settle(page);
				const shown = await snapshot(page);
				verify("owner preview", shown, shown.crop?.y === 39);
			}
			await edge.evaluate(
				(node, { preview, input }) => {
					if (!preview) node.dispatchEvent(new PointerEvent("pointermove", input));
					node.dispatchEvent(new PointerEvent("pointerup", { ...input, buttons: 0 }));
				},
				{ preview, input: { ...down, clientX: stop ? 501 : 500, clientY: 79, bubbles: true } },
			);
			await settle(page);
			const after = await snapshot(page);
			const expected = capture ? (stop || retired ? ["capture"] : ["capture", "bubble"]) : ["up"];
			const detail = { preview, stop, after };
			verify("release phases", detail, after.events.filter((name) => !name.includes(":")).join() === expected.join());
			verify(
				"owner selection",
				detail,
				after.crop?.y === 44 &&
					after.crop.height === 496 &&
					after.events.join() === [...before.events, ...expected, "drag:44:496"].join(),
			);
			if (replacesTarget) {
				const changed =
					fixture === "cropCaptureRemove"
						? (await edge.count()) === 0
						: (await page.locator('section[data-slot="image-cropper"]').count()) === 1;
				verify("owner rerender", detail, changed);
			}
			const output = await checkExport(context, 100, 496);
			verify("owner first row", output, output.topLeft.join() === "0,255,0,255");
		}
	};
}

async function ownerAtClose(
	context: Context,
	fixture: "cropHandoffOwner" | "cropAncestorOwner" | "cropRenderOwner" | "cropLateOwner" = "cropHandoffOwner",
	separateFrame = false,
) {
	const { page, verify } = context;
	for (const clientY of [79, 78]) {
		const top = await pressToResize(context, fixture);
		const before = await snapshot(page);
		verify("keyboard before close", before, before.crop?.y === 41 && before.events.at(-1) === "step-key:41:499");
		const restored = clientY === 79;
		const expectedY = restored ? 41 : 44;
		// Restoring the key position must be distinguishable from a stale keyboard selection.
		if (separateFrame && restored) {
			await top.dispatchEvent("pointermove", { ...down, clientY: 95 });
			await settle(page);
			const preview = await snapshot(page);
			verify("preview before restore", preview, preview.crop?.y === 55 && preview.crop.height === 485);
		}
		const frame = await top.evaluate(
			async (node, { input, separateFrame }) => {
				node.dispatchEvent(new PointerEvent("pointermove", input));
				if (separateFrame) await new Promise(requestAnimationFrame);
				// Release can flush pending React work. Read the controller in the same
				// animation frame, before dispatching pointerup or yielding to the test.
				const crop = separateFrame ? window.cropper.getCrop() : null;
				const shown = crop && { y: crop.y, height: crop.height };
				node.dispatchEvent(new PointerEvent("pointerup", { ...input, buttons: 0 }));
				return shown;
			},
			{ input: { ...down, clientY, bubbles: true }, separateFrame },
		);
		if (separateFrame)
			verify(
				"owner before release",
				{ clientY, expectedY, frame },
				frame?.y === expectedY && frame.height === 540 - expectedY,
			);
		const y = await page.getByText("Unmounted").getAttribute("data-crop-y");
		await settle(page);
		const events = await page.evaluate(() => window.cropEvents);
		const expected = restored ? before.events : [...before.events, "drag:44:496"];
		verify(
			separateFrame ? "owner after frame" : "accepted on close",
			{ clientY, y, events },
			y === String(expectedY) && events.join() === expected.join(),
		);
	}
}

async function closeFromOwner(context: Context) {
	for (const fixture of ["cropAncestorOwner", "cropRenderOwner", "cropLateOwner"] as const)
		await ownerAtClose(context, fixture);
}

export const ownerChecks = {
	cropCloseFromOwner: { run: closeFromOwner },
	cropCloseAfterFrame: { run: (context: Context) => ownerAtClose(context, "cropHandoffOwner", true) },
	cropHandoffOwner: { run: ownerAtClose },
	cropRetiredHandler: { run: ownerEdit("cropRetiredHandler") },
	cropKeyedHandler: { run: ownerEdit("cropKeyedHandler") },
	cropAncestorEdit: { run: ownerEdit("cropAncestorEdit") },
	cropViewportEdit: { run: ownerEdit("cropViewportEdit") },
	cropHandleEdit: { run: ownerEdit("cropHandleEdit") },
	cropCaptureSwap: { run: ownerEdit("cropCaptureSwap") },
	cropCaptureRemove: { run: ownerEdit("cropCaptureRemove") },
};
