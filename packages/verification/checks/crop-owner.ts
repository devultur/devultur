import { settle } from "../server";
import type { Context } from "./context";
import { down, pressToResize } from "./crop-commit";
import { checkExport, snapshot } from "./crop-lifecycle";

const variants = [true, false].flatMap((preview) => [false, true].map((stop) => ({ preview, stop })));

function ownerEdit(
	fixture: "cropAncestorEdit" | "cropViewportEdit" | "cropHandleEdit" | "cropCaptureSwap" | "cropCaptureRemove",
) {
	const capture = fixture === "cropCaptureSwap" || fixture === "cropCaptureRemove";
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
			const expected = capture ? (stop ? ["capture"] : ["capture", "bubble"]) : ["up"];
			const detail = { preview, stop, after };
			verify("release phases", detail, after.events.filter((name) => !name.includes(":")).join() === expected.join());
			verify(
				"owner selection",
				detail,
				after.crop?.y === 44 &&
					after.crop.height === 496 &&
					after.events.join() === [...before.events, ...expected, "drag:44:496"].join(),
			);
			if (capture) {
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

export const ownerChecks = {
	cropAncestorEdit: { run: ownerEdit("cropAncestorEdit") },
	cropViewportEdit: { run: ownerEdit("cropViewportEdit") },
	cropHandleEdit: { run: ownerEdit("cropHandleEdit") },
	cropCaptureSwap: { run: ownerEdit("cropCaptureSwap") },
	cropCaptureRemove: { run: ownerEdit("cropCaptureRemove") },
};
