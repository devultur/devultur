// @vitest-environment jsdom
import { mount } from "@ui-sdk/core/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CONTROLS_REACH, trackControlsReach } from "./controls-reach";
import { stubMediaPlayback } from "./jsdom-media";
import { videoPlayer } from "./video-player";

// A ResizeObserver jsdom lacks: `resize()` calls back as a browser does once the observed element lays out.
function stubResizeObserver() {
	const observed: Element[] = [];
	let callback: () => void = () => {};
	const disconnect = vi.fn();
	vi.stubGlobal(
		"ResizeObserver",
		class {
			constructor(listener: () => void) {
				callback = listener;
			}
			observe(element: Element) {
				observed.push(element);
			}
			disconnect = disconnect;
		},
	);
	return { observed, disconnect, resize: () => callback() };
}

function controlsOf(height: number, paddingTop: string) {
	const controls = document.createElement("div");
	controls.style.paddingTop = paddingTop;
	Object.defineProperty(controls, "offsetHeight", { value: height });
	return controls;
}

afterEach(() => {
	vi.unstubAllGlobals();
	document.body.innerHTML = "";
});

describe("trackControlsReach", () => {
	it("writes how far the controls reach up the player, without their top padding, and clears it when they go", () => {
		const { observed, disconnect, resize } = stubResizeObserver();
		const player = document.createElement("div");
		const controls = controlsOf(148, "32px");
		player.append(controls);

		const stop = trackControlsReach(controls, () => player);
		expect(observed).toEqual([controls]);
		resize();
		expect(player.style.getPropertyValue(CONTROLS_REACH)).toBe("116px");

		stop();
		expect(disconnect).toHaveBeenCalled();
		expect(player.style.getPropertyValue(CONTROLS_REACH)).toBe("");
	});

	it("never writes a negative reach, and leaves the stylesheet's fallback without a ResizeObserver", () => {
		const { resize } = stubResizeObserver();
		const player = document.createElement("div");
		trackControlsReach(controlsOf(0, "32px"), () => player);
		resize();
		expect(player.style.getPropertyValue(CONTROLS_REACH)).toBe("0px");

		vi.stubGlobal("ResizeObserver", undefined);
		const other = document.createElement("div");
		const stop = trackControlsReach(controlsOf(148, "32px"), () => other);
		expect(other.style.getPropertyValue(CONTROLS_REACH)).toBe("");
		stop();
	});

	it("is written on the player for its controls part", () => {
		stubMediaPlayback();
		const { observed, resize } = stubResizeObserver();
		const view = mount(
			videoPlayer,
			{ src: "https://cdn.example.com/clip.mp4" },
			`<root><video as="video"></video><controls><play>Play</play></controls></root>`,
		);
		try {
			const controls = view.part("controls") as HTMLElement;
			expect(observed).toContain(controls);
			Object.defineProperty(controls, "offsetHeight", { value: 104 });
			controls.style.paddingTop = "32px";
			resize();
			expect(view.root.style.getPropertyValue(CONTROLS_REACH)).toBe("72px");
		} finally {
			view.unmount();
		}
		expect(view.root.style.getPropertyValue(CONTROLS_REACH)).toBe("");
	});
});
