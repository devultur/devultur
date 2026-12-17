import { expect, it } from "vitest";
import { audit, features, plan } from "./catalog";
import { apply } from "./mutation";
import { overall } from "./workspace";

it("maps every check and anchors every mutation exactly once", () => expect(audit().errors).toEqual([]));
it("selects loaded and split seek checks for scrub changes", () => {
	expect(plan([], { file: "packages/primitives/src/video-player/scrub.ts" }).features).toEqual([
		"player.big-play",
		"player.reach",
	]);
});
it("selects all keyboard journeys for shortcut changes", () => {
	expect(plan([], { file: "packages/primitives/src/video-player/shortcuts.ts" }).features).toEqual([
		"player.big-play",
		"player.focus",
		"player.sound",
	]);
});
it("expands unknown and shared changes and preserves focused selections", () => {
	for (const file of ["new.ts", "packages/primitives/src/styles.css", "packages/verification/runner.ts"]) {
		expect(plan([], { file }).features).toHaveLength(features.length);
	}
	expect(plan([], { file: "packages/primitives/src/video-player/controls-reach.ts" }).features).toEqual([
		"player.lifecycle",
		"player.reach",
	]);
	expect(plan([], { file: "packages/react/src/parts/image-cropper.tsx" }).features).toEqual([
		"image.cropper",
		"image.steps",
	]);
	expect(plan([], { file: "packages/react/src/parts/transcript.tsx" }).features).toEqual(["transcript.panel"]);
	expect(plan([], { file: "packages/react/src/parts/upload-zone.tsx" }).features).toEqual(["upload.zone"]);
	expect(plan([], { file: "packages/primitives/src/video-player/captions.ts" }).features).toEqual([
		"player.captions",
		"transcript.panel",
	]);
});
it("never promotes gaps or masks a failed assertion", () => {
	expect(overall([])).toBe("blocked");
	expect(overall(["blocked", "pass"])).toBe("partial");
	expect(overall(["fail", "partial", "blocked"])).toBe("fail");
});
it("rejects stale and ambiguous mutations", () => {
	const mutation = {
		id: "example",
		assertion: "sample",
		file: "example",
		check: "example",
		find: "text",
		replace: "replacement",
	};
	expect(() => apply("", mutation)).toThrow();
	expect(() => apply("text text", mutation)).toThrow();
});
it("retains all file selectors, including shared paths before focused ones", () => {
	const panel = "packages/react/src/parts/transcript.tsx";
	const reach = "packages/primitives/src/video-player/controls-reach.ts";
	expect(plan([], { file: [reach, panel] }).features).toEqual(["player.lifecycle", "player.reach", "transcript.panel"]);
	expect(plan([], { file: ["packages/primitives/src/styles.css", panel] }).features).toHaveLength(features.length);
});
