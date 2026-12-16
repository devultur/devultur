import { settle } from "../server";
import type { Context } from "./context";
import { nativeScale } from "./crop-boundary";
import { down, pressToResize } from "./crop-commit";
import { checkExport, snapshot } from "./crop-lifecycle";
import { ownerChecks } from "./crop-owner";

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
		await top.evaluate(
			async (node, { input, separateFrame }) => {
				node.dispatchEvent(new PointerEvent("pointermove", input));
				if (separateFrame) await new Promise(requestAnimationFrame);
				node.dispatchEvent(new PointerEvent("pointerup", { ...input, buttons: 0 }));
			},
			{ input: { ...down, clientY, bubbles: true }, separateFrame },
		);
		const y = await page.getByText("Unmounted").getAttribute("data-crop-y");
		await settle(page);
		const events = await page.evaluate(() => window.cropEvents);
		const expected = clientY === 79 ? before.events : [...before.events, "drag:44:496"];
		verify(
			separateFrame ? "owner after frame" : "accepted on close",
			{ clientY, y, events },
			y === (clientY === 79 ? "41" : "44") && events.join() === expected.join(),
		);
	}
}

async function delayedRoot(context: Context) {
	const { page, verify } = context;
	const top = await pressToResize(context, "cropDelayedRoot");
	await top.dispatchEvent("pointermove", { ...down, clientY: 95 });
	await settle(page);
	await top.dispatchEvent("pointerup", { ...down, clientY: 95, buttons: 0 });
	await settle(page);
	const result = await snapshot(page);
	verify(
		"delayed root release",
		result,
		result.crop?.y === 55 && result.events.join() === "step-key:41:499,drag:55:485",
	);
	await checkExport(context, 100, 485);
}

async function secondPress(context: Context) {
	const { page, verify } = context;
	for (const fixture of ["cropPressCapture", "cropPressHandler"] as const) {
		for (const moved of [true, false]) {
			const top = await pressToResize(context, fixture);
			const first = await snapshot(page);
			verify("first keyboard edit", first, first.crop?.y === 41 && first.events.at(-1) === "step-key:41:499");
			if (moved) await top.dispatchEvent("pointermove", { ...down, clientY: 95 });
			await settle(page);
			await top.evaluate(
				(node, { pointer, moved }) => {
					const input = { ...pointer, bubbles: true };
					node.dispatchEvent(new PointerEvent("pointerup", { ...input, clientY: moved ? 95 : 82, buttons: 0 }));
					node.dispatchEvent(new PointerEvent("pointerdown", input));
					node.dispatchEvent(new PointerEvent("pointercancel", { ...input, buttons: 0 }));
				},
				{ pointer: down, moved },
			);
			await settle(page);
			const result = await snapshot(page);
			const expected = moved ? [...first.events, "drag:55:485", "second"] : [...first.events, "second"];
			verify(
				"separate press edits",
				{ fixture, moved, result },
				result.crop?.y === 44 && result.events.join() === expected.join(),
			);
		}
	}
}

async function closeFromOwner(context: Context) {
	for (const fixture of ["cropAncestorOwner", "cropRenderOwner", "cropLateOwner"] as const)
		await ownerAtClose(context, fixture);
}

function releaseTarget(
	fixture:
		| "cropAncestorUnmountedHandle"
		| "cropRenderUnmountedHandle"
		| "cropViewportUnmountedHandle"
		| "cropCaptureCloseWithBubble"
		| "cropStoppedRelease"
		| "cropCaptureRelease"
		| "cropUnmountedHandle"
		| "cropReplacedRoot",
) {
	return async (context: Context) => {
		const { page, verify } = context;
		for (const clientX of [500, 501]) {
			const top = await pressToResize(context, fixture);
			const before = await snapshot(page);
			verify("key before close", before, before.crop?.y === 41 && before.events.at(-1) === "step-key:41");
			if (fixture === "cropCaptureCloseWithBubble") {
				await top.dispatchEvent("pointermove", { ...down, clientY: 95 });
				await settle(page);
				const preview = await snapshot(page);
				verify("before capture close", preview, preview.crop?.y === 55);
			}
			await top.evaluate(
				(node, input) => {
					node.dispatchEvent(new PointerEvent("pointermove", input));
					node.dispatchEvent(new PointerEvent("pointerup", { ...input, buttons: 0 }));
				},
				{ ...down, clientX, clientY: 79, bubbles: true },
			);
			await settle(page);
			const after = await page.evaluate(() => ({
				events: window.cropEvents,
				y: document.querySelector("[data-crop-y]")?.getAttribute("data-crop-y"),
			}));
			const callbacks = after.events.filter((event) => event === "capture" || event === "up");
			const expectedCallbacks = fixture === "cropReplacedRoot" ? "capture,up" : "up";
			verify("root release", after, !!after.y && callbacks.join() === expectedCallbacks);
			const expected = fixture === "cropCaptureCloseWithBubble" ? "44" : "39";
			verify(
				"no rollback after release",
				after,
				after.y === expected && after.events.filter((event) => event.startsWith("drag:")).join() === `drag:${expected}`,
			);
		}
	};
}

function openRelease(
	action: "press" | "blur" | "Escape" | "idle" | "hover" | "key" | "click" | "controller",
	stop = true,
) {
	return async (context: Context) => {
		const { page, verify } = context;
		const contact = action === "hover" ? { ...down, pointerType: "pen" } : down;
		const top = await pressToResize(context, stop ? "cropStoppedOpen" : "cropOpenRelease", contact);
		const before = await snapshot(page);
		verify("keyboard before stop", before, before.crop?.y === 41 && before.events.at(-1) === "step-key:41");
		const clicks = await top.evaluate(
			(node, { action, input }) => {
				let count = 0;
				if (action === "click") node.parentElement!.addEventListener("click", () => count++);
				node.dispatchEvent(new PointerEvent("pointermove", { ...input, clientY: 79 }));
				node.dispatchEvent(new PointerEvent("pointerup", { ...input, clientY: 79, buttons: 0 }));
				if (action === "press") {
					node.dispatchEvent(new PointerEvent("pointerdown", input));
					document.dispatchEvent(new PointerEvent("pointercancel", input));
				}
				if (action === "blur") window.dispatchEvent(new FocusEvent("blur"));
				if (action === "Escape" || action === "key") {
					const key = action === "key" ? "ArrowUp" : "Escape";
					node.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
				}
				if (action === "hover")
					node.dispatchEvent(new PointerEvent("pointermove", { ...input, clientY: 93, buttons: 0 }));
				if (action === "controller") window.cropper.setCrop({ x: 100, y: 20, width: 800, height: 480, rotation: 0 });
				if (action !== "click") return;
				const click = { bubbles: true, detail: 1, cancelable: true };
				node.dispatchEvent(new MouseEvent("click", click));
				const first = count;
				node.dispatchEvent(new MouseEvent("click", click));
				return [first, count];
			},
			{ action, input: { ...contact, bubbles: true } },
		);
		await settle(page);
		const after = await snapshot(page);
		const expected = [...before.events, "up", "drag:39"];
		if (action === "key") expected.push("step-key:38");
		if (action === "controller") expected.push("imperative:20");
		verify(
			`${stop ? "stopped" : "released"} before ${action}`,
			{ after, clicks },
			after.crop?.y === (action === "key" ? 38 : action === "controller" ? 20 : 39) &&
				after.events.join() === expected.join() &&
				(action !== "click" || clicks?.join() === "0,1"),
		);
	};
}

function remountedPhoto(fixture: "cropReplacedRoot" | "cropReplacedPhoto") {
	return async ({ page, open, verify }: Context) => {
		await open(fixture, 1100);
		await nativeScale(page, 1000);
		const top = page.getByRole("slider", { name: "Top edge" });
		const box = await top.boundingBox();
		if (!box) throw Error("Missing top handle");
		const x = box.x + box.width / 2;
		const y = box.y + box.height / 2;
		await page.mouse.move(x, y);
		await page.mouse.down();
		await page.mouse.move(x, y - 18);
		await settle(page);
		await top.press("ArrowUp");
		await settle(page);
		const before = await snapshot(page);
		verify("key before remount", before, before.crop?.y === 41 && before.events.at(-1) === "step-key:41");
		await page.mouse.move(x, y - 21);
		const image = page.locator('section[data-slot="image-cropper"] img');
		await image.evaluate((node) => (node as HTMLImageElement).decode());
		await settle(page);
		const changed = fixture === "cropReplacedPhoto";
		const photo = await image.evaluate((node) => ({
			width: (node as HTMLImageElement).naturalWidth,
			changed: (node as HTMLImageElement).src.startsWith("data:image/jpeg"),
		}));
		verify("loaded after remount", photo, photo.width === 1000 && photo.changed === changed);
		await page.mouse.up();
		await settle(page);
		const result = await page.evaluate(() => ({
			events: window.cropEvents,
			y: document.querySelector("[data-crop-y]")?.getAttribute("data-crop-y"),
		}));
		const expected = changed ? ["up"] : ["capture", "up", "drag:39"];
		verify(
			"release after remount",
			result,
			result.y === "39" && result.events.join() === [...before.events, ...expected].join(),
		);
	};
}

async function photoOnRelease(context: Context) {
	const { page, verify } = context;
	const handle = await pressToResize(context, "cropPhotoOnRelease");
	await handle.dispatchEvent("pointermove", { ...down, clientY: 79 });
	await settle(page);
	const before = await snapshot(page);
	verify("preview before photo change", before, before.crop?.y === 39 && before.events.join() === "step-key:41");
	await handle.dispatchEvent("pointerup", { ...down, clientY: 79, buttons: 0 });
	await page.locator('img[src^="data:image/jpeg"]').evaluate((node) => (node as HTMLImageElement).decode());
	await settle(page);
	const after = await snapshot(page);
	verify("photo at release", after, after.events.join() === "step-key:41,up");
}

async function releaseBeforeEdit(context: Context, stop = true) {
	const { page, verify } = context;
	for (const preview of [true, false]) {
		const edge = await pressToResize(context, stop ? "cropStoppedOpen" : "cropOpenRelease");
		if (preview) {
			await edge.dispatchEvent("pointermove", { ...down, clientY: 79 });
			await settle(page);
		}
		await edge.evaluate(
			(node, { preview, input }) => {
				if (!preview) node.dispatchEvent(new PointerEvent("pointermove", input));
				node.dispatchEvent(new PointerEvent("pointerup", { ...input, buttons: 0 }));
				node.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
			},
			{ preview, input: { ...down, clientY: 79, bubbles: true } },
		);
		await settle(page);
		const after = await snapshot(page);
		const events = after.events.join();
		const ordered = events === "step-key:41,up,drag:39,parent" || (!stop && events === "step-key:41,up,parent,drag:39");
		verify("drag before parent edit", { preview, after }, ordered && after.crop?.y === 44);
	}
}

export const rootChecks = {
	...ownerChecks,
	cropStoppedOwner: { run: releaseBeforeEdit },
	cropOpenOwner: { run: (context: Context) => releaseBeforeEdit(context, false) },
	cropOpenKey: { run: openRelease("key", false) },
	cropOpenController: { run: openRelease("controller", false) },
	cropPhotoOnRelease: { run: photoOnRelease },
	cropRemountedPhoto: { run: remountedPhoto("cropReplacedRoot") },
	cropReplacedPhoto: { run: remountedPhoto("cropReplacedPhoto") },
	cropStoppedOpen: { run: openRelease("idle") },
	cropStoppedPress: { run: openRelease("press") },
	cropStoppedBlur: { run: openRelease("blur") },
	cropStoppedEscape: { run: openRelease("Escape") },
	cropStoppedHover: { run: openRelease("hover") },
	cropStoppedKey: { run: openRelease("key") },
	cropStoppedClick: { run: openRelease("click") },
	cropStoppedController: { run: openRelease("controller") },
	cropAncestorUnmountedHandle: { run: releaseTarget("cropAncestorUnmountedHandle") },
	cropRenderUnmountedHandle: { run: releaseTarget("cropRenderUnmountedHandle") },
	cropViewportUnmountedHandle: { run: releaseTarget("cropViewportUnmountedHandle") },
	cropCaptureCloseWithBubble: { run: releaseTarget("cropCaptureCloseWithBubble") },
	cropStoppedRelease: { run: releaseTarget("cropStoppedRelease") },
	cropCaptureRelease: { run: releaseTarget("cropCaptureRelease") },
	cropUnmountedHandle: { run: releaseTarget("cropUnmountedHandle") },
	cropReplacedRoot: { run: releaseTarget("cropReplacedRoot") },
	cropSecondPress: { run: secondPress },
	cropCloseFromOwner: { run: closeFromOwner },
	cropCloseAfterFrame: { run: (context: Context) => ownerAtClose(context, "cropHandoffOwner", true) },
	cropHandoffOwner: { run: ownerAtClose },
	cropDelayedRoot: { run: delayedRoot },
};
