import type { OwnerFixture } from "../fixtures";
import { settle } from "../server";
import type { Context } from "./context";
import { acceptedDrag, acceptedStep, publicRootChecks } from "./crop-accepted";
import { down, pressToResize } from "./crop-commit";
import { checkExport, snapshot } from "./crop-lifecycle";

function themedRelease(fixture: OwnerFixture) {
	return async (context: Context) => {
		const { page, verify } = context;
		const phases = fixture.startsWith("cropThemeResolved") ? ["pending", "capture", "preview"] : ["capture", "preview"];
		for (const phase of phases) {
			const preview = phase === "preview";
			const pointer = phase === "pending" ? { ...down, clientX: 502 } : down;
			const edge = await pressToResize(context, fixture, pointer);
			if (fixture === "cropThemeResolvedStable" || fixture === "cropThemeResolvedHostMeasure") {
				const measurements = await page.locator("[data-measurements]").getAttribute("data-measurements");
				verify("single measurement", { measurements }, measurements === "1");
			}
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
			const part = fixture.match(/Scope(Root|Viewport|Selection|Handle)/)?.[1];
			const path = await edge.evaluate(
				(node, { input, preview, checkUnique, slot, handles }) => {
					if (!preview) node.dispatchEvent(new PointerEvent("pointermove", input));
					const phases: boolean[] = [];
					const release = new AbortController();
					for (const capture of [true, false]) {
						document.addEventListener(
							"pointerup",
							() => {
								const control = node.closest(`[data-slot="${slot}"]`);
								const unique =
									control &&
									document.querySelectorAll(`[data-slot="${slot}"]`).length ===
										(slot === "image-cropper-handle" ? handles : 1) &&
									document.querySelectorAll('[data-slot="image-cropper-handle"]').length === handles;
								phases.push(node.isConnected && (!checkUnique || Boolean(unique)));
							},
							{ signal: release.signal, capture },
						);
					}
					try {
						node.dispatchEvent(new PointerEvent("pointerup", { ...input, buttons: 0 }));
					} finally {
						release.abort();
					}
					return phases;
				},
				{
					input: { ...pointer, clientY: 79, bubbles: true },
					preview,
					checkUnique: fixture.startsWith("cropThemeResolvedHostScope"),
					handles: fixture.includes("PublicMultiple") ? 2 : 1,
					slot: part === "Root" ? "image-cropper" : `image-cropper-${part?.toLowerCase() ?? "handle"}`,
				},
			);
			await settle(page);
			const after = await snapshot(page);
			const isHostChange =
				fixture.startsWith("cropThemeResolvedHostRoot") || fixture.startsWith("cropThemeResolvedHostScope");
			const removed = isHostChange && fixture.endsWith("Remove");
			const expected = removed ? "step-key:41:499,capture,drag:44:496" : "step-key:41:499,capture,bubble,drag:45:495";
			verify(
				"themed release",
				{ phase, path, after },
				path.join() === "true,true" && after.events.join() === expected && after.crop?.y === (removed ? 44 : 45),
			);
			if (!isHostChange && fixture.startsWith("cropThemeResolvedHost") && fixture !== "cropThemeResolvedHostMeasure") {
				const stats = await page
					.locator("[data-mounts]")
					.evaluate((node) => ({ mounts: node.getAttribute("data-mounts"), count: node.getAttribute("data-count") }));
				verify("single mounted host", stats, stats.mounts === "SECTION" && stats.count === "1");
			}
			const file = await checkExport(context, 100, removed ? 496 : 495);
			verify("themed first pixel", file, file.topLeft.join() === (removed ? "0,255,0,255" : "255,255,0,255"));
		}
	};
}
function providerHosts(fixture: OwnerFixture, expected: string) {
	return async ({ page, verify, open }: Context) => {
		await open(fixture, 1100);
		const hosts = await page.evaluate(() =>
			["viewport", "selection", "handle"].map(
				(slot) => document.querySelector(`[data-slot="image-cropper-${slot}"]`)?.tagName,
			),
		);
		verify("theme hosts", { fixture, hosts }, hosts.length === 3 && hosts.every((host) => host === expected));
	};
}
async function filteredHandle({ open, page, verify }: Context) {
	await open("cropThemeFiltered", 1100);
	const count = await page.getByRole("slider", { name: "Top edge" }).count();
	verify("filtered handle", { count }, count === 1);
}

export const themeChecks = {
	cropThemeResolvedHostScopeHandlePublicFixedAdd: {
		run: themedRelease("cropThemeResolvedHostScopeHandlePublicFixedAdd"),
	},
	cropThemeResolvedHostScopeHandlePublicMultipleForwardReplace: {
		run: themedRelease("cropThemeResolvedHostScopeHandlePublicMultipleForwardReplace"),
	},
	cropThemeResolvedHostScopeHandlePublicReplace: {
		run: themedRelease("cropThemeResolvedHostScopeHandlePublicReplace"),
	},
	cropThemeResolvedHostScopeHandlePublicMultipleAdd: {
		run: themedRelease("cropThemeResolvedHostScopeHandlePublicMultipleAdd"),
	},
	cropThemeResolvedHostScopeSelectionPublicDepthRemove: {
		run: themedRelease("cropThemeResolvedHostScopeSelectionPublicDepthRemove"),
	},
	cropThemeResolvedHostScopeViewportPublicDepthReplace: {
		run: themedRelease("cropThemeResolvedHostScopeViewportPublicDepthReplace"),
	},
	...publicRootChecks,
	cropThemeResolvedHostScopeViewportDepthAdoptNested: {
		run: themedRelease("cropThemeResolvedHostScopeViewportDepthAdoptNested"),
	},
	cropThemeResolvedHostScopeSelectionDepthAdoptGroup: {
		run: themedRelease("cropThemeResolvedHostScopeSelectionDepthAdoptGroup"),
	},
	cropAcceptedStep: { run: acceptedStep },
	cropAcceptedDrag: { run: acceptedDrag },
	cropThemeResolvedHostScopeRootDepthInsert: { run: themedRelease("cropThemeResolvedHostScopeRootDepthInsert") },
	cropThemeResolvedHostScopeViewportDepthDrop: { run: themedRelease("cropThemeResolvedHostScopeViewportDepthDrop") },
	cropThemeResolvedHostScopeSelectionDepthGroupInsert: {
		run: themedRelease("cropThemeResolvedHostScopeSelectionDepthGroupInsert"),
	},
	cropThemeResolvedHostScopeHandleDepthSameInsert: {
		run: themedRelease("cropThemeResolvedHostScopeHandleDepthSameInsert"),
	},
	cropThemeResolvedHostScopeRootDepthReorderDrop: {
		run: themedRelease("cropThemeResolvedHostScopeRootDepthReorderDrop"),
	},
	cropThemeResolvedHostScopeHandleDepthRetireOwn: {
		run: themedRelease("cropThemeResolvedHostScopeHandleDepthRetireOwn"),
	},
	cropThemeResolvedHostScopeViewportDepthRetireClone: {
		run: themedRelease("cropThemeResolvedHostScopeViewportDepthRetireClone"),
	},
	cropThemeResolvedHostScopeSelectionDepthRetireComposeSwap: {
		run: themedRelease("cropThemeResolvedHostScopeSelectionDepthRetireComposeSwap"),
	},
	cropThemeResolvedHostScopeRootDepthAdoptClone: {
		run: themedRelease("cropThemeResolvedHostScopeRootDepthAdoptClone"),
	},
	cropThemeResolvedHostScopeHandleDepthAdoptOwn: {
		run: themedRelease("cropThemeResolvedHostScopeHandleDepthAdoptOwn"),
	},
	cropThemeResolvedHostScopeHandleStableEqualDropAdd: {
		run: themedRelease("cropThemeResolvedHostScopeHandleStableEqualDropAdd"),
	},
	cropThemeResolvedHostScopeRootStableEqualDropReplace: {
		run: themedRelease("cropThemeResolvedHostScopeRootStableEqualDropReplace"),
	},
	cropThemeResolvedHostScopeSelectionStableReorderKeyedReplace: {
		run: themedRelease("cropThemeResolvedHostScopeSelectionStableReorderKeyedReplace"),
	},
	cropThemeResolvedHostScopeViewportStableReorderPlainAdd: {
		run: themedRelease("cropThemeResolvedHostScopeViewportStableReorderPlainAdd"),
	},
	cropThemeResolvedHostScopeRootStableOverlayTagRemove: {
		run: themedRelease("cropThemeResolvedHostScopeRootStableOverlayTagRemove"),
	},
	cropThemeResolvedHostScopeHandleStableOverlaySiblingKeyAdd: {
		run: themedRelease("cropThemeResolvedHostScopeHandleStableOverlaySiblingKeyAdd"),
	},
	cropThemeResolvedHostScopeSelectionStableShellDropReplace: {
		run: themedRelease("cropThemeResolvedHostScopeSelectionStableShellDropReplace"),
	},
	cropThemeResolvedHostScopeViewportStableShellInsertAdd: {
		run: themedRelease("cropThemeResolvedHostScopeViewportStableShellInsertAdd"),
	},
	cropThemeResolvedHostScopeViewportStableShellInsertRemove: {
		run: themedRelease("cropThemeResolvedHostScopeViewportStableShellInsertRemove"),
	},
	cropThemeResolvedHostRootTagRemove: { run: themedRelease("cropThemeResolvedHostRootTagRemove") },
	cropThemeResolvedHostRootKeyReplace: { run: themedRelease("cropThemeResolvedHostRootKeyReplace") },
	cropThemeResolvedHostRootComponentKeyAdd: { run: themedRelease("cropThemeResolvedHostRootComponentKeyAdd") },
	cropThemeResolvedHostRootToComponentReplace: { run: themedRelease("cropThemeResolvedHostRootToComponentReplace") },
	cropThemeResolvedHostRootToNativeRemove: { run: themedRelease("cropThemeResolvedHostRootToNativeRemove") },
	cropThemeResolvedHostRootComponentReplace: { run: themedRelease("cropThemeResolvedHostRootComponentReplace") },
	cropThemeResolvedHostScopeRootStableFragmentTagReplace: {
		run: themedRelease("cropThemeResolvedHostScopeRootStableFragmentTagReplace"),
	},
	cropThemeResolvedHostScopeViewportStableProviderTagAdd: {
		run: themedRelease("cropThemeResolvedHostScopeViewportStableProviderTagAdd"),
	},
	cropThemeResolvedHostScopeSelectionStableFragmentKeyRemove: {
		run: themedRelease("cropThemeResolvedHostScopeSelectionStableFragmentKeyRemove"),
	},
	cropThemeResolvedHostScopeHandleStableProviderKeyReplace: {
		run: themedRelease("cropThemeResolvedHostScopeHandleStableProviderKeyReplace"),
	},
	cropThemeResolvedHostScopeRootStableDropFragmentReplace: {
		run: themedRelease("cropThemeResolvedHostScopeRootStableDropFragmentReplace"),
	},
	cropThemeResolvedHostScopeSelectionStableInsertFragmentAdd: {
		run: themedRelease("cropThemeResolvedHostScopeSelectionStableInsertFragmentAdd"),
	},
	cropThemeResolvedHostScopeHandleStableDropProviderRemove: {
		run: themedRelease("cropThemeResolvedHostScopeHandleStableDropProviderRemove"),
	},
	cropThemeResolvedHostScopeViewportStableInsertProviderReplace: {
		run: themedRelease("cropThemeResolvedHostScopeViewportStableInsertProviderReplace"),
	},
	cropThemeResolvedHostScopeHandleStableAdjacentKeyReplace: {
		run: themedRelease("cropThemeResolvedHostScopeHandleStableAdjacentKeyReplace"),
	},
	cropThemeResolvedHostScopeSelectionStableDecoratedKeyAdd: {
		run: themedRelease("cropThemeResolvedHostScopeSelectionStableDecoratedKeyAdd"),
	},
	cropThemeResolvedHostScopeRootHtmlAdd: { run: themedRelease("cropThemeResolvedHostScopeRootHtmlAdd") },
	cropThemeResolvedHostScopeSelectionHtmlReplace: {
		run: themedRelease("cropThemeResolvedHostScopeSelectionHtmlReplace"),
	},
	cropThemeResolvedHostScopeViewportHtmlRemove: { run: themedRelease("cropThemeResolvedHostScopeViewportHtmlRemove") },
	cropThemeResolvedHostScopeHandleHtmlReplace: { run: themedRelease("cropThemeResolvedHostScopeHandleHtmlReplace") },
	cropThemeResolvedHostScopeHandleIncomingAdd: { run: themedRelease("cropThemeResolvedHostScopeHandleIncomingAdd") },
	cropThemeResolvedHostScopeRootFragmentReplace: {
		run: themedRelease("cropThemeResolvedHostScopeRootFragmentReplace"),
	},
	cropThemeResolvedHostScopeViewportProviderReplace: {
		run: themedRelease("cropThemeResolvedHostScopeViewportProviderReplace"),
	},
	cropThemeResolvedHostScopeSelectionFragmentRemove: {
		run: themedRelease("cropThemeResolvedHostScopeSelectionFragmentRemove"),
	},
	cropThemeResolvedHostScopeSelectionProviderAdd: {
		run: themedRelease("cropThemeResolvedHostScopeSelectionProviderAdd"),
	},
	cropThemeResolvedHostMeasure: { run: themedRelease("cropThemeResolvedHostMeasure") },
	cropThemeResolvedHostSelection: { run: themedRelease("cropThemeResolvedHostSelection") },
	cropThemeResolvedHostViewport: { run: themedRelease("cropThemeResolvedHostViewport") },
	cropThemeResolvedHostMount: { run: themedRelease("cropThemeResolvedHostMount") },
	cropThemeResolvedHostFragment: { run: themedRelease("cropThemeResolvedHostFragment") },
	cropThemeResolvedHostProvider: { run: themedRelease("cropThemeResolvedHostProvider") },
	cropThemeResolvedClass: { run: themedRelease("cropThemeResolvedClass") },
	cropThemeResolvedLazy: { run: themedRelease("cropThemeResolvedLazy") },
	cropThemeResolvedLazyFilter: { run: themedRelease("cropThemeResolvedLazyFilter") },
	cropThemeResolvedKey: { run: themedRelease("cropThemeResolvedKey") },
	cropThemeResolvedConsumer: { run: themedRelease("cropThemeResolvedConsumer") },
	cropThemeResolvedToDefault: { run: themedRelease("cropThemeResolvedToDefault") },
	cropThemeResolvedFromDefault: { run: themedRelease("cropThemeResolvedFromDefault") },
	cropThemeResolvedComposed: { run: themedRelease("cropThemeResolvedComposed") },
	cropThemeResolvedStable: { run: themedRelease("cropThemeResolvedStable") },
	cropThemeResolvedToComponent: { run: themedRelease("cropThemeResolvedToComponent") },
	cropThemeResolvedToNative: { run: themedRelease("cropThemeResolvedToNative") },
	cropThemeResolvedRemoved: { run: themedRelease("cropThemeResolvedRemoved") },
	cropThemeResolvedJsx: { run: themedRelease("cropThemeResolvedJsx") },
	cropThemeResolvedFunction: { run: themedRelease("cropThemeResolvedFunction") },
	cropThemeResolvedDefault: { run: themedRelease("cropThemeResolvedDefault") },
	cropThemeResolvedAdjust: { run: themedRelease("cropThemeResolvedAdjust") },
	cropThemeResolvedTrack: { run: themedRelease("cropThemeResolvedTrack") },
	cropThemeResolvedRetire: { run: themedRelease("cropThemeResolvedRetire") },
	cropThemeResolvedNested: { run: themedRelease("cropThemeResolvedNested") },
	cropThemeResolvedViewport: { run: themedRelease("cropThemeResolvedViewport") },
	cropThemeResolvedSelection: { run: themedRelease("cropThemeResolvedSelection") },
	cropThemeResolvedMemo: { run: themedRelease("cropThemeResolvedMemo") },
	cropThemeResolvedRef: { run: themedRelease("cropThemeResolvedRef") },
	cropThemeResolvedLive: { run: themedRelease("cropThemeResolvedLive") },
	cropThemeFiltered: { run: filteredHandle },
	cropProviderOmit: { run: providerHosts("cropProviderOmit", "SECTION") },
	cropProviderInherited: { run: providerHosts("cropProviderInherited", "SECTION") },
	cropProviderClear: { run: providerHosts("cropProviderClear", "DIV") },
	cropProviderReplace: { run: providerHosts("cropProviderReplace", "ARTICLE") },
	cropThemeCallback: { run: themedRelease("cropThemeCallback") },
	cropThemeBareCallback: { run: themedRelease("cropThemeBareCallback") },
	cropThemeCaptureProps: { run: themedRelease("cropThemeCaptureProps") },
	cropThemeDoubleClick: { run: themedRelease("cropThemeDoubleClick") },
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
