import type { OwnerFixture } from "../fixtures";
import { settle } from "../server";
import type { Context } from "./context";
import { down, pressToResize } from "./crop-commit";
import { checkExport, snapshot } from "./crop-lifecycle";
import { renderChecks } from "./crop-render";

const variants = [true, false].flatMap((preview) => [false, true].map((stop) => ({ preview, stop })));

type NextInput = "mouseup" | "keyup" | "focusin" | "focusout" | "pointercancel" | "contextmenu";
type Interrupt = "cropImmediateCapture" | "cropImmediateBubble" | "cropImmediateDocument";
type Boundary = "cropNativeCapture" | "cropNativeBubble" | "cropDocumentNext" | "cropAncestorNext";

async function release(
	context: Context,
	fixture: OwnerFixture,
	preview: boolean,
	clientX: number,
	action: "release" | "immediate" | "doubleClick" | NextInput = "release",
) {
	const { page, verify } = context;
	const edge = await pressToResize(context, fixture);
	const before = await snapshot(page);
	verify("keyboard before owner", before, before.crop?.y === 41 && before.events.join() === "step-key:41:499");
	if (preview) {
		await edge.dispatchEvent("pointermove", { ...down, clientY: 79 });
		await settle(page);
		const shown = await snapshot(page);
		verify("owner preview", shown, shown.crop?.y === 39);
	}
	const atRelease = await edge.evaluate(
		(node, { preview, input, action }) => {
			if (!preview) node.dispatchEvent(new PointerEvent("pointermove", input));
			node.dispatchEvent(new PointerEvent("pointerup", { ...input, buttons: 0, altKey: action === "immediate" }));
			const state = { events: window.cropEvents.slice(), y: window.cropper.getCrop()?.y };
			if (action === "doubleClick") node.dispatchEvent(new MouseEvent("dblclick", input));
			if (action !== "release" && action !== "immediate" && action !== "doubleClick")
				node.dispatchEvent(new Event(action, { bubbles: true }));
			return state;
		},
		{ preview, action, input: { ...down, clientX, clientY: 79, bubbles: true } },
	);
	await settle(page);
	const after = await snapshot(page);
	return { before, after, edge, atRelease };
}

function interruptedOwner(fixture: Interrupt) {
	return async (context: Context) => {
		for (const { preview, stop: restore } of variants) {
			const { before, after, atRelease } = await release(context, fixture, preview, restore ? 501 : 500);
			const y = restore ? 41 : 44;
			const height = 540 - y;
			const commits = restore ? [] : ["drag:44:496"];
			const expected = [...before.events, "immediate", ...commits].join();
			if (fixture !== "cropImmediateDocument") {
				context.verify(
					"immediate handler",
					{ preview, restore, atRelease },
					atRelease.y === y && [expected, [...before.events, "immediate"].join()].includes(atRelease.events.join()),
				);
			}
			context.verify(
				"immediate decision",
				{ preview, restore, after },
				after.crop?.y === y && after.crop.height === height && after.events.join() === expected,
			);
			const output = await checkExport(context, 100, height);
			context.verify("immediate export", output, output.topLeft.join() === (restore ? "255,0,0,255" : "0,255,0,255"));
		}
	};
}

function eventBoundary(fixture: Boundary) {
	const separate = fixture === "cropDocumentNext" || fixture === "cropAncestorNext";
	const actions = separate ? (["doubleClick"] as const) : (["release", "immediate"] as const);
	const cases = variants.flatMap((variant) => actions.map((action) => ({ ...variant, action })));
	return async (context: Context) => {
		for (const { preview, stop: restore, action } of cases) {
			const { before, after, atRelease } = await release(context, fixture, preview, restore ? 501 : 500, action);
			const y = restore ? 41 : 44;
			const expected = separate
				? ["stopped", "drag:39:501", "edit"]
				: restore
					? ["native", "edit"]
					: ["native", "edit", "drag:44:496"];
			context.verify(
				separate ? "edit after release" : "last React handler",
				{ preview, y, action, atRelease, after },
				after.crop?.y === y &&
					after.crop.height === 540 - y &&
					after.events.join() === [...before.events, ...expected].join(),
			);
			const output = await checkExport(context, 100, 540 - y);
			context.verify("owner row", output, output.topLeft.join() === (restore ? "255,0,0,255" : "0,255,0,255"));
		}
	};
}

function ownerEdit(fixture: OwnerFixture) {
	const removesEdge = fixture === "cropCaptureRemove" || fixture.startsWith("cropRemove");
	const replacesTarget = fixture === "cropCaptureSwap" || removesEdge;
	const retired =
		fixture.startsWith("cropSlot") ||
		fixture === "cropDropRender" ||
		fixture === "cropForwardedHandler" ||
		fixture === "cropMemoHandle" ||
		fixture === "cropMemoSdk" ||
		fixture === "cropRetiredHandler" ||
		fixture === "cropFunctionHandler";
	const adjustsInBubble =
		fixture === "cropChangeRender" ||
		fixture === "cropWrapperDefault" ||
		fixture === "cropLayoutBubble" ||
		fixture.startsWith("cropInside");
	const capture = adjustsInBubble || replacesTarget || retired || fixture === "cropKeyedHandler";
	return async (context: Context) => {
		const { page, verify } = context;
		for (const { preview, stop } of variants) {
			const { before, after, edge } = await release(context, fixture, preview, stop ? 501 : 500);
			const expected = capture ? (stop || retired ? ["capture"] : ["capture", "bubble"]) : ["up"];
			const y = adjustsInBubble && !stop ? 45 : 44;
			const height = 540 - y;
			const detail = { preview, stop, after };
			if (fixture === "cropInsideClonedHandle") {
				const classes = await edge.getAttribute("class");
				verify("cloned handle class", { classes }, classes?.split(" ").includes("slot-handle") === true);
			}
			if (fixture === "cropInsideThemedHandle" || fixture === "cropInsideThemedSwap") {
				const theme = await edge.getAttribute("data-theme");
				verify("nested handle theme", { theme }, theme === "handle");
			}
			verify("release phases", detail, after.events.filter((name) => !name.includes(":")).join() === expected.join());
			verify(
				"owner selection",
				detail,
				after.crop?.y === y &&
					after.crop.height === height &&
					after.events.join() === [...before.events, ...expected, `drag:${y}:${height}`].join(),
			);
			if (replacesTarget) {
				const changed = removesEdge
					? (await edge.count()) === 0
					: (await page.locator('section[data-slot="image-cropper"]').count()) === 1;
				verify("owner rerender", detail, changed);
			}
			const output = await checkExport(context, 100, height);
			verify("owner first row", output, output.topLeft.join() === (y === 44 ? "0,255,0,255" : "255,255,0,255"));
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

function nextInput(input: NextInput) {
	return async (context: Context) => {
		for (const { preview, stop: restore } of variants) {
			const { before, after } = await release(context, "cropNextInput", preview, restore ? 501 : 500, input);
			const y = restore ? 41 : 44;
			const expected = [...before.events, "ancestor", "drag:39:501", "edit"];
			context.verify(
				`release before ${input}`,
				{ preview, y, after },
				after.events.join() === expected.join() && after.crop?.y === y && after.crop.height === 540 - y,
			);
			const output = await checkExport(context, 100, 540 - y);
			context.verify("next input row", output, output.topLeft.join() === (restore ? "255,0,0,255" : "0,255,0,255"));
		}
	};
}

export const ownerChecks = {
	cropInsideThemedSwap: { run: ownerEdit("cropInsideThemedSwap") },
	cropInsideAddSection: { run: ownerEdit("cropInsideAddSection") },
	cropInsideAddViewport: { run: ownerEdit("cropInsideAddViewport") },
	cropInsideDropViewport: { run: ownerEdit("cropInsideDropViewport") },
	cropInsideClonedHandle: { run: ownerEdit("cropInsideClonedHandle") },
	cropInsideDefaultSection: { run: ownerEdit("cropInsideDefaultSection") },
	cropInsideDefaultFunction: { run: ownerEdit("cropInsideDefaultFunction") },
	cropInsideThemedHandle: { run: ownerEdit("cropInsideThemedHandle") },
	cropInsideForwardPair: { run: ownerEdit("cropInsideForwardPair") },
	cropInsideFixedPair: { run: ownerEdit("cropInsideFixedPair") },
	cropSlotForwardPair: { run: ownerEdit("cropSlotForwardPair") },
	cropSlotFixedPair: { run: ownerEdit("cropSlotFixedPair") },
	cropRemovePlain: { run: ownerEdit("cropRemovePlain") },
	cropRemoveFrame: { run: ownerEdit("cropRemoveFrame") },
	cropSlotLayout: { run: ownerEdit("cropSlotLayout") },
	cropInsideLayout: { run: ownerEdit("cropInsideLayout") },
	cropSlotCustomViewport: { run: ownerEdit("cropSlotCustomViewport") },
	cropInsideCustomViewport: { run: ownerEdit("cropInsideCustomViewport") },
	cropInsideDropSection: { run: ownerEdit("cropInsideDropSection") },
	cropInsideDropKey: { run: ownerEdit("cropInsideDropKey") },
	cropInsideFixedJsx: { run: ownerEdit("cropInsideFixedJsx") },
	cropInsideFixedPosition: { run: ownerEdit("cropInsideFixedPosition") },
	cropInsideFixedElement: { run: ownerEdit("cropInsideFixedElement") },
	cropSlotFixed: { run: ownerEdit("cropSlotFixed") },
	cropDropRender: { run: ownerEdit("cropDropRender") },
	cropChangeRender: { run: ownerEdit("cropChangeRender") },
	cropSlotTag: { run: ownerEdit("cropSlotTag") },
	cropSlotKey: { run: ownerEdit("cropSlotKey") },
	cropSlotViewport: { run: ownerEdit("cropSlotViewport") },
	cropSlotForward: { run: ownerEdit("cropSlotForward") },
	cropSlotFunction: { run: ownerEdit("cropSlotFunction") },
	cropLayoutBubble: { run: ownerEdit("cropLayoutBubble") },
	cropWrapperDefault: { run: ownerEdit("cropWrapperDefault") },
	cropInsideForward: { run: ownerEdit("cropInsideForward") },
	cropForwardedHandler: { run: ownerEdit("cropForwardedHandler") },
	cropInsideFunction: { run: ownerEdit("cropInsideFunction") },
	cropInsideElement: { run: ownerEdit("cropInsideElement") },

	cropMemoHandle: { run: ownerEdit("cropMemoHandle") },
	cropMemoSdk: { run: ownerEdit("cropMemoSdk") },
	...renderChecks,
	cropNextMouse: { run: nextInput("mouseup") },
	cropNextKey: { run: nextInput("keyup") },
	cropNextFocus: { run: nextInput("focusin") },
	cropNextBlur: { run: nextInput("focusout") },
	cropNextCancel: { run: nextInput("pointercancel") },
	cropNextMenu: { run: nextInput("contextmenu") },

	cropNativeCapture: { run: eventBoundary("cropNativeCapture") },
	cropNativeBubble: { run: eventBoundary("cropNativeBubble") },
	cropDocumentNext: { run: eventBoundary("cropDocumentNext") },
	cropAncestorNext: { run: eventBoundary("cropAncestorNext") },
	cropFunctionHandler: { run: ownerEdit("cropFunctionHandler") },

	cropImmediateCapture: { run: interruptedOwner("cropImmediateCapture") },
	cropImmediateBubble: { run: interruptedOwner("cropImmediateBubble") },
	cropImmediateDocument: { run: interruptedOwner("cropImmediateDocument") },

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
