import { type DecisionFixture, decisionFixtures } from "../crop-decision-fixtures";
import { settle } from "../server";
import type { Context } from "./context";
import { nativeScale } from "./crop-boundary";
import { down } from "./crop-commit";
import { checkExport, snapshot } from "./crop-lifecycle";

const viewport = '[data-slot="image-cropper-viewport"]';
async function openDecision({ open, page }: Context, fixture: DecisionFixture) {
	await open(fixture, 1100);
	await nativeScale(page, 1000);
	return fixture.includes("Box") ? page.getByRole("slider", { name: "Top edge" }) : page.locator(viewport);
}
async function releaseDecision(context: Context, fixture: DecisionFixture) {
	const { page, verify } = context;
	const replace = fixture.endsWith("Photo");
	for (const sync of replace ? [false] : [true, false]) {
		const target = await openDecision(context, fixture);
		const src = await page.locator("img").getAttribute("src");
		await target.dispatchEvent("pointerdown", down);
		await target.dispatchEvent("pointermove", { ...down, clientY: 82 });
		await page.waitForFunction(() => window.cropper.getCrop()?.y !== 60);
		await target.evaluate(
			(node, { input, replace, sync }) => {
				node.dispatchEvent(new PointerEvent("pointermove", input));
				node.dispatchEvent(new PointerEvent("pointerup", { ...input, buttons: 0 }));
				if (!replace) window.editAfterRelease(sync);
			},
			{ input: { ...down, clientY: 79, bubbles: true }, replace, sync },
		);
		if (replace) {
			await page.waitForFunction((src) => document.querySelector("img")?.getAttribute("src") !== src, src);
			await page.locator("img").evaluate((img) => (img as HTMLImageElement).decode());
		}
		await settle(page);
		const after = await snapshot(page);
		verify(
			"release owner",
			after,
			after.crop?.y === 44 && after.events.join() === (replace ? "replace" : "seen:43,drag:43:800"),
		);
		const file = await checkExport(context, 100);
		verify("release photo pixel", file, file.topLeft.join() === (replace ? "255,0,0,255" : "0,255,0,255"));
	}
}
async function contacts(context: Context, fixture: DecisionFixture) {
	const { page, verify } = context;
	const releases = fixture.endsWith("Repeat") ? [false, true] : [false];
	const cases = releases.flatMap((stop) => [true, false].map((primaryFirst) => ({ primaryFirst, stop })));
	for (const { primaryFirst, stop } of cases) {
		const top = await openDecision(context, fixture);
		const first = { ...down, pointerType: "touch" };
		const second = { ...first, pointerId: 2, isPrimary: false, clientX: 545 };
		const lifted = primaryFirst ? first : second;
		const active = primaryFirst ? second : first;
		await top.dispatchEvent("pointerdown", first);
		await top.dispatchEvent("pointerdown", second);
		await top.dispatchEvent("pointerup", { ...lifted, buttons: 0 });
		await top.dispatchEvent("pointermove", { ...active, clientY: 79 });
		await page.waitForFunction(() => window.cropper.getCrop()?.y !== 60);
		const step = fixture.endsWith("Step");
		if (step) await page.getByRole("slider", { name: "Selection" }).press("ArrowUp");
		const back = fixture.endsWith("Return");
		const clientY = back ? 100 : 65;
		await top.dispatchEvent("pointermove", { ...active, clientY });
		await settle(page);
		if (stop)
			await top.evaluate((node) =>
				node.addEventListener("pointerup", (event) => event.stopPropagation(), { once: true }),
			);
		await top.dispatchEvent("pointerup", { ...active, clientY, buttons: 0 });
		await top.dispatchEvent("pointermove", { ...active, clientY: 110, buttons: 0 });
		await settle(page);
		const after = await snapshot(page);
		const dragging = await page.locator("[data-dragging]").count();
		const y = back ? 64 : fixture.endsWith("Repeat") ? 70 : 88;
		const expected = step ? ["step-key:76:800", "drag:88:800"] : [`drag:${y}:800`];
		verify(
			"remaining contact",
			{ after, dragging, primaryFirst, stop },
			dragging === 0 && after.crop?.y === y && after.events.join() === expected.join(),
		);
		const file = await checkExport(context, 100);
		verify(
			"transferred pixel",
			file,
			file.topLeft.join() === (back ? "238,0,255,255" : y === 70 ? "255,255,255,255" : "7,8,9,255"),
		);
	}
}
async function zoom(context: Context, fixture: DecisionFixture) {
	const { page, verify } = context;
	const target = await openDecision(context, fixture);
	const wheel = fixture.endsWith("Wheel");
	const imperative = fixture.endsWith("Controller");
	const back = fixture.endsWith("Return");
	for (const value of [1.7, 1.8]) {
		if (wheel) await target.dispatchEvent("wheel", { clientX: 500, clientY: 300, deltaY: -30 });
		else if (imperative) await page.evaluate((value) => window.cropper.setZoom(value), value);
		else
			await page.getByLabel("Zoom").evaluate((node, value) => {
				Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(node, String(value));
				node.dispatchEvent(new Event("input", { bubbles: true }));
			}, value);
	}
	if (wheel) await page.waitForFunction(() => window.cropEvents.some((event) => event.startsWith("wheel:")));
	else if (!imperative) await page.getByLabel("Zoom").dispatchEvent("change");
	await settle(page);
	const after = await snapshot(page);
	const width = back ? 800 : 600;
	const events = imperative
		? "input,imperative:120:600,input"
		: back
			? "input,input"
			: wheel
				? "input,input,wheel:120:600"
				: "input,input,zoom-input:120:600";
	verify("accepted zoom", after, after.events.join() === events && after.crop?.width === width);
	const file = await checkExport(context, back ? 100 : 200, back ? 480 : 360, width);
	verify("zoom pixel", file, file.topLeft.join() === (back ? "4,5,6,255" : "255,0,0,255"));
}
async function commands(context: Context, fixture: DecisionFixture) {
	const { page, verify } = context;
	const target = await openDecision(context, fixture);
	const button = fixture.includes("Button");
	const rotate = fixture.endsWith("Rotate");
	const native = fixture.includes("Native");
	const box = fixture.includes("Box");
	await target.dispatchEvent("pointerdown", down);
	await target.dispatchEvent("pointermove", { ...down, clientY: 79 });
	await page.waitForFunction(() => window.cropper.getCrop()?.y !== 60);
	if (button) await page.getByText(rotate ? "Rotate" : "Flip", { exact: true }).click();
	await target.evaluate(
		(node, args) => {
			node.dispatchEvent(new PointerEvent("pointerup", args.input));
			if (args.native) node.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
		},
		{ input: { ...down, clientY: 79, buttons: 0, bubbles: true }, native },
	);
	await settle(page);
	const after = await snapshot(page);
	const events = native
		? `up,drag:${box ? 39 : 77}:800,edit`
		: button
			? rotate
				? "rotate-press:96:501"
				: "flip-press:32:800"
			: "imperative:44:800";
	const y = button ? (rotate ? 96 : 32) : 44;
	verify("last effective command", after, after.events.join() === events && after.crop?.y === y);
	if (!button) {
		const result = await checkExport(context, 100);
		verify("owner decision pixel", result, result.topLeft.join() === "0,255,0,255");
		return;
	}
	await page.getByRole("button", { name: "Confirm" }).click();
	await page.waitForFunction(() => window.cropFiles.length > 0);
	const size = await page.evaluate(async () => {
		const image = await createImageBitmap(window.cropFiles[0]);
		try {
			return [image.width, image.height];
		} finally {
			image.close();
		}
	});
	verify("transformed size", size, size.join() === (rotate ? "501,800" : "800,501"));
}
function checkFor(fixture: DecisionFixture) {
	if (fixture.includes("Native") || fixture.includes("Button") || fixture.endsWith("Command")) return commands;
	if (fixture.includes("Handoff")) return contacts;
	if (fixture.includes("Zoom")) return zoom;
	return releaseDecision;
}
export const decisionChecks = Object.fromEntries(
	(Object.keys(decisionFixtures) as DecisionFixture[]).map((fixture) => {
		const run = checkFor(fixture);
		return [fixture, { run: (context: Context) => run(context, fixture) }];
	}),
);
