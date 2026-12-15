import { settle, slot } from "../server";
import type { Check, Context } from "./context";
import { near } from "./context";
import { measure } from "./reach";

async function note({ open, page, verify }: Context) {
	await open("beside");
	const start = await measure(page, "beside");
	verify("note layout", start, near(start.written, 96) && near(start.expected, 96));
	const note = page.locator("[data-name=note]");
	async function check(name: string, delta: number) {
		await settle(page);
		const actual = await measure(page, "beside");
		verify(name, actual, near(actual.written, actual.expected) && near(actual.expected, start.expected + delta));
	}
	await note.evaluate((element) => ((element as HTMLElement).style.height = "64px"));
	await check("taller sibling", 40);
	await note.evaluate((element) => ((element as HTMLElement).style.marginTop = "20px"));
	await check("sibling margin", 60);
	// Insertion gives the old ResizeObserver no previously watched element to report.
	await page.locator("[data-name=app-wrapper]").evaluate((wrapper) => {
		const line = document.createElement("div");
		line.dataset.name = "added";
		line.style.height = "30px";
		wrapper.append(line);
	});
	await check("inserted sibling", 90);
	await page.locator("[data-name=added]").evaluate((element) => element.remove());
	await check("removed added row", 60);
	await note.evaluate((element) => {
		const style = (element as HTMLElement).style;
		style.transition = "margin-top 1s";
		style.marginTop = "60px";
	});
	await settle(page);
	const running = await note.evaluate((element) =>
		element.getAnimations().some((animation) => animation.playState === "running"),
	);
	verify("in motion", { running }, running);
	await note.evaluate((element) => element.remove());
	await check("removed sibling", -24);
}
async function interaction({ open, page, verify }: Context, mode: "hover" | "focus-within") {
	await open();
	await page.mouse.move(680, 890);
	await page.addStyleTag({ content: `${slot("")}:${mode} ${slot("controls")}{margin-bottom:48px}` });
	await settle(page);
	const initial = await measure(page, "default");
	const mute = page.locator(slot("mute"));
	if (mode === "hover") await page.mouse.move(300, 100);
	else await mute.focus();
	await settle(page);
	const raised = await measure(page, "default");
	if (mode === "hover") await page.mouse.move(680, 890);
	else await mute.blur();
	await settle(page);
	const restored = await measure(page, "default");
	verify(
		mode,
		{ initial, raised, restored },
		initial.written === 72 &&
			raised.written === 120 &&
			raised.expected === 120 &&
			restored.written === 72 &&
			restored.expected === 72,
	);
}
async function periodic({ open, page, verify }: Context, change: "scripted" | "stylesheet" | "endless") {
	await open();
	const initial = await measure(page, "default");
	if (change === "scripted")
		await page.locator(slot("controls")).evaluate(async (element) => {
			await element.animate([{ marginBottom: "0px" }, { marginBottom: "90px" }], { duration: 300, fill: "forwards" })
				.finished;
		});
	if (change === "stylesheet")
		await page.addStyleTag({ content: `${slot("")} ${slot("controls")}{margin-bottom:48px}` });
	if (change === "endless") {
		await page.addStyleTag({
			content: `@keyframes lift {0%,100%{margin-bottom:48px}} ${slot("controls")}{animation:lift 60s 200ms infinite}`,
		});
		await page.waitForTimeout(225);
	}
	await page.waitForTimeout(600);
	const measured = await measure(page, "default");
	const expected = change === "scripted" ? 162 : 120;
	verify(
		change,
		{ initial, measured },
		initial.written === 72 && measured.expected === expected && measured.written === expected,
	);
}
export const movementChecks: Record<string, Check> = {
	note: { run: note, withoutPolling: true },
	hover: { run: (context) => interaction(context, "hover"), withoutPolling: true },
	focusWithin: { run: (context) => interaction(context, "focus-within"), withoutPolling: true },
	scripted: { run: (context) => periodic(context, "scripted") },
	stylesheet: { run: (context) => periodic(context, "stylesheet") },
	endless: { run: (context) => periodic(context, "endless") },
};
