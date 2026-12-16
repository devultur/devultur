import { settle } from "../server";
import type { Context } from "./context";
import { down, pressToResize } from "./crop-commit";
import { checkExport, snapshot } from "./crop-lifecycle";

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
	fixture: "cropStoppedRelease" | "cropCaptureRelease" | "cropUnmountedHandle" | "cropReplacedRoot",
) {
	return async (context: Context) => {
		const { page, verify } = context;
		for (const clientX of [500, 501]) {
			const top = await pressToResize(context, fixture);
			const before = await snapshot(page);
			verify("key before close", before, before.crop?.y === 41 && before.events.at(-1) === "step-key:41");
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
			verify(
				"root release",
				after,
				after.events.filter((event) => event === "up").length === 1 &&
					!!after.y &&
					(fixture !== "cropReplacedRoot" || after.events.includes("capture")),
			);
			verify(
				"no rollback after release",
				after,
				after.y === "39" && after.events.filter((event) => event.startsWith("drag:")).join() === "drag:39",
			);
		}
	};
}

export const rootChecks = {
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
