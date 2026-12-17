import { settle } from "../server";
import type { Context } from "./context";
import { nativeScale } from "./crop-boundary";
import { down, pressToResize } from "./crop-commit";
import { interruptionChecks } from "./crop-interruptions";
import { checkExport, snapshot } from "./crop-lifecycle";

export async function acceptedStep(context: Context) {
	const { page, verify } = context;
	for (const clientY of [null, 81, 84, 95]) {
		const top = await pressToResize(context, "cropAcceptedStep");
		const initial = await snapshot(page);
		verify("accepted keyboard crop", initial, initial.events.join() === "step-key:44:496" && initial.crop?.y === 44);
		if (clientY !== null) {
			await top.dispatchEvent("pointermove", { ...down, clientY });
			await settle(page);
		}
		await top.dispatchEvent("pointerup", { ...down, clientY: clientY ?? 82, buttons: 0 });
		await settle(page);
		const final = await snapshot(page);
		const y = clientY === null ? 44 : clientY - 40;
		const expected = y === 44 ? initial.events : [...initial.events, `drag:${y}:${540 - y}`];
		verify(
			"movement after accepted key",
			{ clientY, final },
			final.crop?.y === y && final.events.join() === expected.join(),
		);
		const file = await checkExport(context, 100, 540 - y);
		if (y === 44) verify("accepted key pixel", file, file.topLeft.join() === "0,255,0,255");
	}
}

export async function acceptedDrag(context: Context) {
	const { page, open, verify } = context;
	await open("cropAcceptedDrag", 1100);
	await nativeScale(page, 1000);
	const top = page.getByRole("slider", { name: "Top edge" });
	await top.dispatchEvent("pointerdown", down);
	await top.dispatchEvent("pointermove", { ...down, clientY: 82 });
	await settle(page);
	await top.dispatchEvent("pointerup", { ...down, clientY: 82, buttons: 0 });
	await settle(page);
	const final = await snapshot(page);
	verify("accepted drag crop", final, final.crop?.y === 44 && final.events.join() === "drag:44:496");
	const file = await checkExport(context, 100, 496);
	verify("accepted drag pixel", file, file.topLeft.join() === "0,255,0,255");
}

export function defaultRelease(fixture: "cropDefaultRoot" | "cropFunctionRoot") {
	return async ({ open, page, verify }: Context) => {
		await open(fixture, 1100);
		const root = page.locator('[data-slot="image-cropper"]');
		await root.dispatchEvent("pointerdown", down);
		await root.dispatchEvent("pointerup", { ...down, buttons: 0 });
		await settle(page);
		const state = await snapshot(page);
		verify("default release handlers", state, state.events.join() === "capture,up");
	};
}

export function gridRelease(fixture: `cropGrid${"Frame" | "Box"}${"" | "Repeat" | "Return"}`) {
	return async (context: Context) => {
		const { open, page, verify } = context;
		const frame = fixture.startsWith("cropGridFrame");
		await open(fixture, 1100);
		await nativeScale(page, 1000);
		const target = frame
			? page.locator('[data-slot="image-cropper-viewport"]')
			: page.getByRole("slider", { name: "Top edge" });
		await target.dispatchEvent("pointerdown", down);
		await target.dispatchEvent("pointermove", { ...down, clientY: 79 });
		await settle(page);
		const returning = fixture.endsWith("Return");
		const clientY = returning ? 100 : fixture.endsWith("Repeat") ? 78 : 79;
		if (clientY !== 79) {
			await target.dispatchEvent("pointermove", { ...down, clientY });
			await settle(page);
		}
		const before = await snapshot(page);
		await target.dispatchEvent("pointerup", { ...down, clientY, buttons: 0 });
		await settle(page);
		const final = await snapshot(page);
		const y = returning ? 64 : frame ? 70 : 30;
		const height = frame ? 480 : 540 - y;
		verify(
			"grid commit",
			{ before, final },
			before.crop?.y === y && final.crop?.y === y && final.events.join() === `drag:${y}:${height}`,
		);
		const file = await checkExport(context, 100, height);
		verify(
			"grid pixel",
			file,
			file.topLeft.join() === (returning ? "238,0,255,255" : frame ? "255,255,255,255" : "255,0,255,255"),
		);
	};
}

async function delayedResize(context: Context) {
	const { page, verify } = context;
	const edge = await pressToResize(context, "cropDelayedResize");
	await edge.dispatchEvent("pointerup", { ...down, clientY: 82, buttons: 0 });
	await settle(page);
	const final = await snapshot(page);
	verify(
		"key after delayed resize",
		final,
		final.events.join() === "before-key:42,step-key:41:499" && final.crop?.y === 41,
	);
	await checkExport(context, 100, 499);
}

export const publicRootChecks = {
	...interruptionChecks,
	cropGridBoxRepeat: { run: gridRelease("cropGridBoxRepeat") },
	cropGridFrameRepeat: { run: gridRelease("cropGridFrameRepeat") },
	cropGridBoxReturn: { run: gridRelease("cropGridBoxReturn") },
	cropGridFrameReturn: { run: gridRelease("cropGridFrameReturn") },
	cropDelayedResize: { run: delayedResize },
	cropDefaultRoot: { run: defaultRelease("cropDefaultRoot") },
	cropFunctionRoot: { run: defaultRelease("cropFunctionRoot") },
	cropGridBox: { run: gridRelease("cropGridBox") },
	cropGridFrame: { run: gridRelease("cropGridFrame") },
};
