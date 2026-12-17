import { settle } from "../server";
import type { Context } from "./context";
import { nativeScale } from "./crop-boundary";
import { down, waitForTopResize } from "./crop-commit";
import { decisionChecks } from "./crop-decision";
import { finalChecks } from "./crop-final";
import { checkExport, snapshot } from "./crop-lifecycle";
import { seriesChecks } from "./crop-series";
import { sessionChecks } from "./crop-session";

function interrupted(fixture: "cropPlainStop" | "cropCancelledStep" | "cropInterruptedZoom" | "cropInterruptedPan") {
	return async (context: Context) => {
		const { open, page, verify } = context;
		const frame = fixture === "cropInterruptedPan";
		await open(fixture, 1100);
		await nativeScale(page, 1000);
		const target = frame
			? page.locator('[data-slot="image-cropper-viewport"]')
			: page.getByRole("slider", { name: "Top edge" });
		await target.dispatchEvent("pointerdown", down);
		await target.dispatchEvent("pointermove", { ...down, clientY: 82 });
		if (frame) await settle(page);
		else await waitForTopResize(page);
		if (frame) await page.evaluate(() => window.cropper.setCrop({ ...window.cropper.getCrop()!, x: 75 }));
		if (fixture === "cropCancelledStep") await target.press("ArrowUp");
		if (fixture === "cropInterruptedZoom") await target.press("+");
		await settle(page);
		const before = await snapshot(page);
		if (fixture === "cropInterruptedZoom") {
			verify("zoom adjustment", before, before.events.join() === "zoom-key:92:398" && before.crop?.y === 92);
		}
		const clientY = frame ? 79 : 70;
		await target.dispatchEvent("pointermove", { ...down, clientY });
		await settle(page);
		await target.dispatchEvent("pointerup", { ...down, clientY, buttons: 0 });
		await settle(page);
		const after = await snapshot(page);
		const dragging = await page.locator("[data-dragging]").count();
		const y = frame ? 77 : 30;
		const height = frame ? 480 : 510;
		verify(
			"final movement saved",
			{ before, after, dragging },
			dragging === 0 && after.crop?.y === y && after.events.join() === [...before.events, `drag:${y}:${height}`].join(),
		);
		const file = await checkExport(context, 100, height);
		verify("final movement pixel", file, file.topLeft.join() === (frame ? "255,136,0,255" : "255,0,255,255"));
		if (fixture === "cropInterruptedZoom") {
			await open(fixture, 1100);
			await nativeScale(page, 1000);
			await target.dispatchEvent("pointerdown", down);
			await target.dispatchEvent("pointermove", { ...down, clientY: 82 });
			await waitForTopResize(page);
			await target.press("+");
			await settle(page);
			await target.dispatchEvent("pointerup", { ...down, clientY: 82, buttons: 0 });
			await settle(page);
			const final = await snapshot(page);
			verify("zoom saved once", final, final.events.join() === "zoom-key:92:398" && final.crop?.y === 92);
		}
	};
}
export const interruptionChecks = {
	...finalChecks,
	...decisionChecks,
	...seriesChecks,
	...sessionChecks,
	cropPlainStop: { run: interrupted("cropPlainStop") },
	cropCancelledStep: { run: interrupted("cropCancelledStep") },
	cropInterruptedZoom: { run: interrupted("cropInterruptedZoom") },
	cropInterruptedPan: { run: interrupted("cropInterruptedPan") },
};
