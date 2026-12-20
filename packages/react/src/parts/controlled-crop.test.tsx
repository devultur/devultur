// @vitest-environment jsdom
import { useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import {
	createImageCropperController,
	ImageCropper,
	ImageCropperConfirm,
	ImageCropperImage,
	type ImageCropperProps,
	ImageCropperViewport,
} from "./image-cropper";

afterEach(cleanup);
const initial = { x: 100, y: 60, width: 800, height: 480 };
const modes = ["box", "frame"] as const;
function load(width = 1000) {
	const image = screen.getByRole("img");
	Object.defineProperties(image, {
		naturalWidth: { value: width, configurable: true },
		naturalHeight: { value: 600, configurable: true },
	});
	fireEvent.load(image);
}
const cases = ["flush", "normal", "commit", "layout", "ignored"] as const;
it.each(
	modes.flatMap((mode) => cases.map((kind) => ({ kind, mode }))),
)("commits the owner's $mode crop after a $kind update", ({ mode, kind }) => {
	const controller = createImageCropperController();
	const events: string[] = [];
	function Follow({ ready }: { ready: boolean }) {
		useLayoutEffect(() => {
			if (ready) controller.flip();
		}, [ready]);
		return null;
	}
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		function apply() {
			controller.setCrop({ ...initial, y: 43 });
			if (kind !== "layout" && kind !== "commit") controller.flip();
		}
		return (
			<>
				<button type="button" onClick={apply}>
					Apply
				</button>
				<Follow ready={kind === "layout" && crop?.y === 35} />
				<ImageCropper
					src="a"
					mode={mode}
					crop={crop}
					controller={controller}
					onCropChange={(next) => {
						// Only a separate render (effect or commit) can expose a corrected
						// first crop to the following command.
						if (!next.flipX) return setCrop(kind === "layout" || kind === "commit" ? { ...next, y: 35 } : next);
						if (kind === "ignored") return;
						const corrected = { ...next, y: kind === "normal" || kind === "flush" ? 50 : next.y };
						if (kind === "flush") return flushSync(() => setCrop(corrected));
						setCrop(corrected);
					}}
					onCropCommit={(next) => {
						events.push(`${next.y}:${next.flipX}`);
						if (kind === "commit" && events.length === 1) controller.flip();
					}}
				>
					<ImageCropperViewport>
						<ImageCropperImage alt="Photo" />
					</ImageCropperViewport>
				</ImageCropper>
			</>
		);
	}
	render(<Owner />);
	load();
	fireEvent.click(screen.getByText("Apply"));
	const first = kind === "layout" || kind === "commit" ? 35 : 43;
	const expected = kind === "normal" || kind === "flush" ? 50 : first;
	expect(controller.getCrop()).toMatchObject({ y: expected, flipX: kind !== "ignored" });
	expect(events).toEqual(kind === "ignored" ? [`${first}:false`] : [`${first}:false`, `${expected}:true`]);
});
it.each(
	modes.flatMap((mode) => [true, false].map((controlled) => ({ mode, controlled }))),
)("accepts a new $mode decision after rejection (controlled=$controlled)", ({ mode, controlled }) => {
	const requests: string[] = [];
	function view(src: string, override = false) {
		return (
			<ImageCropper
				src={src}
				mode={mode}
				crop={override ? initial : undefined}
				onCropChange={(_, details) => {
					if (details.reason !== "image-load") return;
					requests.push(src);
					if (requests.length === 2) details.cancel();
				}}
			>
				<ImageCropperViewport>
					<ImageCropperImage alt="Photo" />
				</ImageCropperViewport>
				<ImageCropperConfirm onCrop={() => {}}>Save</ImageCropperConfirm>
			</ImageCropper>
		);
	}
	const mounted = render(view("a"));
	load();
	mounted.rerender(view("b"));
	load();
	expect(screen.getByText("Save")).toHaveProperty("disabled", true);
	if (controlled) mounted.rerender(view("b", true));
	else {
		mounted.rerender(view("c"));
		mounted.rerender(view("b"));
		load();
		expect(requests).toEqual(["a", "b", "b"]);
	}
	expect(screen.getByText("Save")).toHaveProperty("disabled", false);
});

it.each(
	modes.flatMap((mode) =>
		["control", "flush", "disabled", "source", "limit", "enable"].map((kind) => ({ mode, kind })),
	),
)("uses the current $mode options in a preceding layout effect ($kind)", ({ mode, kind }) => {
	const controller = createImageCropperController();
	const events: string[] = [];
	const asked: string[] = [];
	const results: boolean[] = [];
	function Follow({ ready }: { ready: boolean }) {
		useLayoutEffect(() => {
			if (ready) results.push(kind === "limit" ? controller.setZoom(6) : controller.flip());
		}, [ready]);
		return null;
	}
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		const ready = crop?.y === 35;
		return (
			<>
				<button
					type="button"
					onClick={() =>
						kind === "enable" ? setCrop({ ...initial, y: 35 }) : controller.setCrop({ ...initial, y: 43 })
					}
				>
					Apply
				</button>
				<Follow ready={ready} />
				<ImageCropper
					src={ready && kind === "source" ? "b" : "a"}
					mode={mode}
					crop={crop}
					controller={controller}
					maxZoom={ready && kind === "limit" ? 2 : 10}
					disabled={kind === "enable" ? !ready : kind === "disabled" && ready}
					onCropChange={(next) => {
						asked.push(`${next.y}:${next.flipX}`);
						if (next.y !== 43) return setCrop(next);
						const adjusted = { ...next, y: 35 };
						if (kind === "flush") return flushSync(() => setCrop(adjusted));
						setCrop(adjusted);
					}}
					onCropCommit={(next) => {
						events.push(`${next.y}:${next.flipX}`);
					}}
				>
					<ImageCropperViewport>
						<ImageCropperImage alt="Photo" />
					</ImageCropperViewport>
				</ImageCropper>
			</>
		);
	}
	render(<Owner />);
	load();
	fireEvent.click(screen.getByText("Apply"));
	if (kind === "enable") {
		expect(results).toEqual([true]);
		expect(events).toEqual(["35:true"]);
		return;
	}
	if (kind === "source" || kind === "disabled") {
		expect(asked).toEqual(["43:false"]);
		expect(results).toEqual([false]);
		return;
	}
	if (kind === "limit") {
		expect(controller.getCrop()?.width).toBe(500);
		return;
	}
	expect(events).toEqual(["35:false", "35:true"]);
});

const batchCases = [
	"batch",
	"keep",
	"copy",
	"cancel",
	"repeat",
	"ignoreFlip",
	"copyFlip",
	"origin",
	"originCopy",
	"originIgnore",
];
const layoutCases = [...batchCases, "decline", "correct", "enable"];
it.each(
	modes.flatMap((mode) => layoutCases.map((kind) => ({ mode, kind }))),
)("orders a $mode layout change after a synchronous $kind render", ({ mode, kind }) => {
	const controller = createImageCropperController();
	const saves: string[] = [];
	const results: boolean[] = [];
	function Follow({ ready }: { ready: boolean }) {
		useLayoutEffect(() => {
			if (!ready) return;
			results.push(controller.flip());
			if (kind === "enable") results.push(controller.setZoom(6));
		}, [ready]);
		return null;
	}
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		const [ready, setReady] = useState(false);
		function apply() {
			if (kind === "enable") return setReady(true);
			if (batchCases.includes(kind)) controller.setCrop({ ...initial, y: 49 });
			if (kind.startsWith("origin")) return controller.setCrop({ ...initial });
			if (kind === "repeat") {
				controller.setCrop({ ...initial, y: 51 });
				controller.setCrop({ ...initial, y: 49 });
			}
			controller.setCrop({ ...initial, y: 43 });
		}
		return (
			<>
				<button type="button" onClick={apply}>
					Apply
				</button>
				<Follow ready={ready} />
				<ImageCropper
					src="a"
					mode={mode}
					crop={crop}
					controller={controller}
					maxZoom={ready ? 2 : 10}
					disabled={kind === "enable" && !ready}
					onCropChange={(next, details) => {
						if (kind.startsWith("origin") && next.y === 60 && !next.flipX)
							return flushSync(() => {
								setReady(true);
								setCrop(kind === "originCopy" ? { ...initial } : next);
							});
						if (next.flipX && (kind === "ignoreFlip" || kind === "originIgnore")) return;
						if (next.flipX && kind === "copyFlip") return setCrop({ ...initial, y: 35 });
						if (next.y !== 43 || next.flipX) return setCrop(next);
						if (kind === "correct") flushSync(() => setCrop({ ...initial }));
						flushSync(() => {
							setReady(true);
							if (kind === "keep") return;
							if (kind === "copy") return setCrop({ ...initial, y: 49 });
							if (kind === "cancel" || kind === "repeat") return details.cancel();
							setCrop(kind === "decline" ? { ...initial } : { ...next, y: 35 });
						});
					}}
					onCropCommit={(next) => saves.push(`${next.y}:${next.flipX}`)}
				>
					<ImageCropperViewport>
						<ImageCropperImage alt="Photo" />
					</ImageCropperViewport>
				</ImageCropper>
			</>
		);
	}
	render(<Owner />);
	load();
	fireEvent.click(screen.getByText("Apply"));
	if (kind === "enable") {
		expect(results).toEqual([true, true]);
		expect(controller.getCrop()?.width).toBe(500);
		return;
	}
	if (kind === "origin") return expect(saves).toEqual(["49:false", "60:false", "60:true"]);
	if (kind === "originCopy") return expect(saves).toEqual(["60:true"]);
	if (kind === "originIgnore") return expect(saves).toEqual(["49:false", "60:false"]);
	if (kind === "repeat") return expect(saves).toEqual(["49:false", "51:false", "49:false", "49:true"]);
	if (kind === "ignoreFlip" || kind === "copyFlip") return expect(saves).toEqual(["49:false", "35:false"]);
	if (["keep", "copy", "cancel"].includes(kind)) return expect(saves).toEqual(["49:false", "49:true"]);
	if (kind === "decline") return expect(saves).toEqual(["60:true"]);
	const prior = kind === "batch" ? ["49:false"] : [];
	expect(saves).toEqual([...prior, "35:false", "35:true"]);
});
