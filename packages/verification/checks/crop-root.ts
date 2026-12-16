import { settle } from "../server";
import type { Context } from "./context";
import { down, pressToResize } from "./crop-commit";
import { checkExport, snapshot } from "./crop-lifecycle";

async function ownerAtClose(context: Context) {
	const { page, verify } = context;
	for (const clientY of [79, 78]) {
		const top = await pressToResize(context, "cropHandoffOwner");
		const before = await snapshot(page);
		verify("keyboard before close", before, before.crop?.y === 41 && before.events.at(-1) === "step-key:41:499");
		await top.evaluate(
			(node, input) => {
				node.dispatchEvent(new PointerEvent("pointermove", input));
				node.dispatchEvent(new PointerEvent("pointerup", { ...input, buttons: 0 }));
			},
			{ ...down, clientY, bubbles: true },
		);
		const y = await page.getByText("Unmounted").getAttribute("data-crop-y");
		await settle(page);
		const events = await page.evaluate(() => window.cropEvents);
		const expected = clientY === 79 ? before.events : [...before.events, "drag:44:496"];
		verify(
			"accepted on close",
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

export const rootChecks = { cropHandoffOwner: { run: ownerAtClose }, cropDelayedRoot: { run: delayedRoot } };
