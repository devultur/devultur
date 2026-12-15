import { control, observe } from "../screen";
import { slot } from "../server";
import type { Context } from "./context";

export async function frameSession({ open, engine, page, verify }: Context) {
	await open("frame");
	const screen = control(page, "frame");
	const snapshot = await screen({ command: "snapshot", engine });
	const { parts, revision } = snapshot;
	verify(
		"frame parts",
		parts,
		Array.isArray(parts) && parts.includes("big-play") && parts.includes("controls") && typeof revision === "string",
	);
	const position = await observe(page, "frame", "above-seek");
	verify("frame hit", position.values, position.status === "pass");
	const request = {
		command: "drive",
		engine,
		revision: String(revision),
		action: "style",
		ref: "controls",
		name: "margin-bottom",
		value: "24px",
	};
	const applied = await screen(request);
	const stale = await screen(request);
	const reach = await observe(page, "frame", "reach");
	const margin = await page
		.frameLocator("iframe")
		.locator(slot("controls"))
		.evaluate((element) => getComputedStyle(element).marginBottom);
	verify(
		"frame revision",
		{ margin, applied, stale, reach },
		margin === "24px" && applied.status === "pass" && stale.reason === "staleScreen" && reach.status === "pass",
	);
	await page
		.frameLocator("iframe")
		.locator("video")
		.click({ position: { x: 90, y: 60 } });
	const focused = await observe(page, "frame", "focus");
	verify("frame focus", focused.values, focused.status === "pass");
}
