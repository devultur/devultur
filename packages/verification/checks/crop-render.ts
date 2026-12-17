import type { RenderFixture } from "../fixtures";
import { settle } from "../server";
import type { Context } from "./context";
import { down, pressToResize } from "./crop-commit";
import { checkExport, snapshot } from "./crop-lifecycle";
import { themeChecks } from "./crop-theme";

const decisions = [41, 43].flatMap((y) => [true, false].map((sync) => ({ y, sync })));

function renderCheck(fixture: RenderFixture) {
	const reading = fixture.startsWith("cropRead");
	const releases = fixture === "cropReadCapture" || fixture === "cropReadHandle" ? [true, false] : [true];
	const cases = [true, false].flatMap((preview) =>
		(reading ? decisions : [{ y: 44, sync: true }]).flatMap((decision) =>
			releases.map((immediate) => ({ ...decision, preview, immediate })),
		),
	);
	return async (context: Context) => {
		const { page, verify } = context;
		for (const { preview, sync, y, immediate } of cases) {
			const top = await pressToResize(context, fixture);
			const before = await snapshot(page);
			verify("keyboard origin", before, before.events.join() === "step-key:41:499" && before.crop?.y === 41);
			if (preview) {
				await top.dispatchEvent("pointermove", { ...down, clientY: 79 });
				await settle(page);
				const shown = await snapshot(page);
				verify("rendered move", shown, shown.crop?.y === 39);
			}
			const accepted = await top.evaluate(
				(node, { input, preview, reading, sync }) => {
					if (!preview) node.dispatchEvent(new PointerEvent("pointermove", input));
					node.dispatchEvent(new PointerEvent("pointerup", { ...input, buttons: 0 }));
					const atRelease = window.cropper.getCrop()?.y;
					if (reading) window.editAfterRelease(sync);
					return atRelease;
				},
				{
					input: { ...down, altKey: !immediate, clientX: y === 41 ? 501 : 500, clientY: 79, bubbles: true },
					preview,
					sync,
					reading,
				},
			);
			await settle(page);
			const after = await snapshot(page);
			const expected = reading
				? [...(fixture === "cropReadCapture" ? [] : [`read:${y}`]), ...(y === 41 ? [] : ["drag:43:497"])]
				: ["row:44", "drag:44:496"];
			verify(
				reading ? "read without edit" : "current render inputs",
				{ preview, sync, y, immediate, accepted, after },
				accepted === y &&
					after.events.join() === [...before.events, ...expected].join() &&
					after.crop?.y === 44 &&
					after.crop.height === 496,
			);
			const output = await checkExport(context, 100, 496);
			verify("current image row", output, output.topLeft.join() === "0,255,0,255");
		}
	};
}
function stableFocus(
	fixture: "cropLayoutFocus" | "cropOmittedFocus" | "cropFocusHandle" | "cropFocusViewport" | "cropForwardFocus",
) {
	return async (context: Context) => {
		const { page, open, verify } = context;
		await open(fixture, 1100);
		const handle = page.getByRole("slider", { name: "Top edge" });
		await handle.focus();
		const original = await handle.elementHandle();
		if (!original) throw Error("Missing top edge");
		for (const y of [59, 58]) {
			await page.keyboard.press("ArrowUp");
			await settle(page);
			const measurement = await original.evaluate((node) => ({
				connected: node.isConnected,
				focused: document.activeElement === node,
				row: window.cropper.getCrop()?.y,
				events: window.cropEvents,
			}));
			verify(
				"same focused control",
				{ y, measurement },
				measurement.connected && measurement.focused && measurement.row === y,
			);
		}
		const result = await snapshot(page);
		verify("two keyboard steps", result, result.events.join() === "step-key:59:481,step-key:58:482");
		const output = await checkExport(context, 100, 482);
		verify("keyboard first row", output, output.topLeft.join() === "0,255,255,255");
	};
}

async function lockedConfirm({ page, open, verify }: Context) {
	await open("cropSlottedConfirm", 1100);
	await page.getByRole("button", { name: "Lock", exact: true }).click();
	await settle(page);
	const button = page.getByRole("button", { name: "Confirm" });
	const disabled = await button.isDisabled();
	await button.evaluate((node) => (node as HTMLButtonElement).click());
	await settle(page);
	const files = await page.evaluate(() => window.cropFiles.length);
	verify("locked confirm", { disabled, files }, disabled && files === 0);
	await page.getByRole("button", { name: "Unlock", exact: true }).click();
	await checkExport({ page, verify }, 100);
}
function changedHandle(fixture: "cropInsideLocalComponent" | "cropInsideLocal" | "cropInsideClonedLabel") {
	return async (context: Context) => {
		const { page, verify } = context;
		for (const preview of [false, true]) {
			const top = await pressToResize(context, fixture);
			const local = fixture !== "cropInsideClonedLabel";
			if (!local) {
				const label = await top.getAttribute("aria-label");
				verify("cloned label", { label }, label === "Custom top edge");
				const panels = await page.locator("[data-panel=clone].cloned-panel").count();
				verify("cloned panel", { panels }, panels === 1);
			}
			if (preview) {
				await top.dispatchEvent("pointermove", { ...down, clientY: 79 });
				await settle(page);
			}
			const before = await snapshot(page);
			verify(
				"local origin",
				before,
				before.crop?.y === (preview ? 39 : 41) && before.events.join() === "step-key:41:499",
			);
			const seen = await top.evaluate(
				(node, { input, local, preview }) => {
					if (!preview) node.dispatchEvent(new PointerEvent("pointermove", input));
					if (local) node.dispatchEvent(new PointerEvent("pointerover", input));
					const target = document.querySelector('[data-slot="image-cropper-handle"]');
					const replaced = target !== node && target?.tagName === "SECTION" && !node.isConnected;
					target?.dispatchEvent(new PointerEvent("pointerup", { ...input, buttons: 0 }));
					return { replaced, connected: target?.isConnected };
				},
				{ input: { ...down, clientY: 79, bubbles: true }, local, preview },
			);
			await settle(page);
			const after = await snapshot(page);
			verify(
				"mounted release",
				{ preview, seen, after },
				seen.replaced === local &&
					seen.connected === true &&
					after.events.join() === "step-key:41:499,capture,bubble,drag:45:495" &&
					after.crop?.y === 45,
			);
			const file = await checkExport(context, 100, 495);
			verify("mounted first row", file, file.topLeft.join() === "255,255,0,255");
		}
	};
}
function sharedControls(fixture: "cropSharedHandles" | "cropSharedTags" | "cropInsideOwnTheme") {
	return async (context: Context) => {
		const { page, verify } = context;
		for (const preview of [false, true]) {
			const top = await pressToResize(context, fixture);
			const themed = fixture === "cropInsideOwnTheme";
			if (preview) {
				await top.dispatchEvent("pointermove", { ...down, clientY: 79 });
				await settle(page);
			}
			const before = await snapshot(page);
			verify(
				"before shared release",
				before,
				before.crop?.y === (preview ? 39 : 41) && before.events.join() === "step-key:41:499",
			);
			const during = await top.evaluate(
				(node, { input, preview }) => {
					if (!preview) node.dispatchEvent(new PointerEvent("pointermove", input));
					const bottom = document.querySelector('[aria-label="Bottom edge"]');
					const names: string[] = [];
					const release = new AbortController();
					document.addEventListener(
						"pointerup",
						() => {
							names.push(node.getAttribute("aria-label") ?? "", bottom?.getAttribute("aria-label") ?? "");
						},
						{ once: true, signal: release.signal },
					);
					try {
						node.dispatchEvent(new PointerEvent("pointerup", { ...input, buttons: 0 }));
					} finally {
						release.abort();
					}
					return { names, top: node.isConnected, bottom: bottom?.isConnected, theme: node.getAttribute("data-theme") };
				},
				{ preview, input: { ...down, clientY: 79, bubbles: true } },
			);
			await settle(page);
			const after = await snapshot(page);
			const expected = [
				"step-key:41:499",
				"capture",
				...(themed ? [] : ["Top edge/Bottom edge"]),
				"bubble",
				"drag:45:495",
			];
			const identity = themed
				? during.theme === "handle" && during.names[0] === "Top edge"
				: during.names.join() === "Top edge,Bottom edge" && during.bottom;
			verify(
				"shared release identity",
				{ preview, during, after },
				!!identity && during.top && after.events.join() === expected.join() && after.crop?.y === 45,
			);
			const result = await checkExport(context, 100, 495);
			verify("shared first pixel", result, result.topLeft.join() === "255,255,0,255");
		}
	};
}
export const renderChecks = {
	...themeChecks,
	cropSharedHandles: { run: sharedControls("cropSharedHandles") },
	cropSharedTags: { run: sharedControls("cropSharedTags") },
	cropInsideOwnTheme: { run: sharedControls("cropInsideOwnTheme") },
	cropInsideLocalComponent: { run: changedHandle("cropInsideLocalComponent") },
	cropInsideLocal: { run: changedHandle("cropInsideLocal") },
	cropInsideClonedLabel: { run: changedHandle("cropInsideClonedLabel") },
	cropSlottedConfirm: { run: lockedConfirm },
	cropLayoutFocus: { run: stableFocus("cropLayoutFocus") },
	cropOmittedFocus: { run: stableFocus("cropOmittedFocus") },
	cropForwardFocus: { run: stableFocus("cropForwardFocus") },
	cropFocusHandle: { run: stableFocus("cropFocusHandle") },
	cropFocusViewport: { run: stableFocus("cropFocusViewport") },
	cropRenderRow: { run: renderCheck("cropRenderRow") },
	cropRenderChild: { run: renderCheck("cropRenderChild") },
	cropReadHandle: { run: renderCheck("cropReadHandle") },
	cropReadCapture: { run: renderCheck("cropReadCapture") },
	cropReadThenEdit: { run: renderCheck("cropReadThenEdit") },
};
