import { settle } from "../server";
import type { Context } from "./context";
import { nativeScale } from "./crop-boundary";
import { down, pressToResize } from "./crop-commit";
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
