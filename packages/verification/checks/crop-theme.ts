import type { OwnerFixture } from "../fixtures";
import { settle } from "../server";
import type { Context } from "./context";
import { down, pressToResize } from "./crop-commit";
import { checkExport, snapshot } from "./crop-lifecycle";

function themedRelease(fixture: OwnerFixture) {
	return async (context: Context) => {
		const { page, verify } = context;
		for (const preview of [false, true]) {
			const edge = await pressToResize(context, fixture);
			if (fixture === "cropThemeTyped") {
				const label = await edge.getAttribute("aria-label");
				verify("public handle identity", { label }, label === "Custom top edge");
			} else {
				const theme = await edge.getAttribute("data-theme");
				verify("private theme", { theme }, theme === "handle");
			}
			if (preview) {
				await edge.dispatchEvent("pointermove", { ...down, clientY: 79 });
				await settle(page);
			}
			const before = await snapshot(page);
			verify(
				"themed origin",
				before,
				before.crop?.y === (preview ? 39 : 41) && before.events.join() === "step-key:41:499",
			);
			const path = await edge.evaluate(
				(node, { input, preview }) => {
					if (!preview) node.dispatchEvent(new PointerEvent("pointermove", input));
					const phases: boolean[] = [];
					const release = new AbortController();
					document.addEventListener(
						"pointerup",
						() => {
							phases.push(node.isConnected);
						},
						{ signal: release.signal, capture: true },
					);
					document.addEventListener(
						"pointerup",
						() => {
							phases.push(node.isConnected);
						},
						{ signal: release.signal },
					);
					try {
						node.dispatchEvent(new PointerEvent("pointerup", { ...input, buttons: 0 }));
					} finally {
						release.abort();
					}
					return phases;
				},
				{ input: { ...down, clientY: 79, bubbles: true }, preview },
			);
			await settle(page);
			const after = await snapshot(page);
			verify(
				"themed release",
				{ preview, path, after },
				path.join() === "true,true" &&
					after.events.join() === "step-key:41:499,capture,bubble,drag:45:495" &&
					after.crop?.y === 45,
			);
			const file = await checkExport(context, 100, 495);
			verify("themed first pixel", file, file.topLeft.join() === "255,255,0,255");
		}
	};
}
export const themeChecks = {
	cropThemeParentAdd: { run: themedRelease("cropThemeParentAdd") },
	cropThemeParentDrop: { run: themedRelease("cropThemeParentDrop") },
	cropThemeDefault: { run: themedRelease("cropThemeDefault") },
	cropThemeBare: { run: themedRelease("cropThemeBare") },
	cropThemeTag: { run: themedRelease("cropThemeTag") },
	cropThemeKey: { run: themedRelease("cropThemeKey") },
	cropThemeAdd: { run: themedRelease("cropThemeAdd") },
	cropThemeFunction: { run: themedRelease("cropThemeFunction") },
	cropThemeMixed: { run: themedRelease("cropThemeMixed") },
	cropThemeElement: { run: themedRelease("cropThemeElement") },
	cropThemeDrop: { run: themedRelease("cropThemeDrop") },
	cropThemeTyped: { run: themedRelease("cropThemeTyped") },
};
