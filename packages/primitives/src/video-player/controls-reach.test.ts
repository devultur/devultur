// @vitest-environment jsdom
import { mount } from "@ui-sdk/core/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CONTROLS_REACH, createControlsReach } from "./controls-reach";
import { stubMediaPlayback } from "./jsdom-media";
import { videoPlayer } from "./video-player";

// A ResizeObserver jsdom lacks: `resize()` calls back as a browser does once an observed element lays out.
function stubResizeObserver() {
	const observed = new Set<Element>();
	const options: unknown[] = [];
	let callback: () => void = () => {};
	vi.stubGlobal(
		"ResizeObserver",
		class {
			constructor(listener: () => void) {
				callback = listener;
			}
			observe(element: Element, option: unknown) {
				observed.add(element);
				options.push(option);
			}
			unobserve(element: Element) {
				observed.delete(element);
			}
			disconnect() {
				observed.clear();
			}
		},
	);
	return { observed, options, resize: () => callback() };
}

// jsdom lays nothing out: the offsets a browser would give.
function layOut(element: HTMLElement, box: { top?: number; height?: number; parent?: HTMLElement | null }) {
	Object.defineProperty(element, "offsetTop", { configurable: true, value: box.top ?? 0 });
	Object.defineProperty(element, "offsetHeight", { configurable: true, value: box.height ?? 0 });
	Object.defineProperty(element, "offsetParent", { configurable: true, value: box.parent ?? null });
}

function playerOf(height: number, parent: HTMLElement = document.body) {
	const root = document.createElement("div");
	root.dataset.slot = "video-player";
	Object.defineProperty(root, "clientHeight", { configurable: true, value: height });
	parent.append(root);
	return root;
}

function controlsIn(parent: HTMLElement, box: { top: number; height: number; offsetParent?: HTMLElement }) {
	const controls = document.createElement("div");
	controls.dataset.slot = "video-player-controls";
	controls.style.paddingTop = "32px";
	parent.append(controls);
	layOut(controls, { top: box.top, height: box.height, parent: box.offsetParent ?? parent });
	return controls;
}

afterEach(() => {
	vi.unstubAllGlobals();
	document.body.innerHTML = "";
});

describe("createControlsReach", () => {
	it("writes how far the controls reach up from the player's bottom edge, without their top padding", () => {
		const { observed, options, resize } = stubResizeObserver();
		const root = playerOf(450);
		const reach = createControlsReach();
		reach.attachRoot(root);
		// A bar floating 24px over the bottom edge: 104px tall, its top at 322.
		const controls = controlsIn(root, { top: 322, height: 104 });
		const detach = reach.attachControls(controls);
		expect([...observed]).toEqual([root, controls]);
		expect(options).toEqual([{ box: "border-box" }, { box: "border-box" }]);

		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("96px");

		detach();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("");
	});

	it("measures controls in a wrapper of the app's own, from the wrapper's place in the player", () => {
		const { resize } = stubResizeObserver();
		const root = playerOf(450);
		const wrapper = document.createElement("div");
		root.append(wrapper);
		layOut(wrapper, { top: 250, height: 200, parent: root });
		// The controls, with a 64px line of the app's own under them.
		const controls = controlsIn(wrapper, { top: 32, height: 104 });
		const reach = createControlsReach();
		reach.attachRoot(root);
		reach.attachControls(controls);
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("136px");
	});

	it("counts every group of the player, ui-sdk binding only one: the one reaching highest", () => {
		const { observed, resize } = stubResizeObserver();
		const root = playerOf(450);
		const reach = createControlsReach();
		reach.attachRoot(root);
		const bottom = controlsIn(root, { top: 346, height: 104 });
		const wrapped = controlsIn(root, { top: 302, height: 148 });
		// Never one along the top, a hidden one, or a player's inside it.
		controlsIn(root, { top: 0, height: 76 });
		const hidden = controlsIn(root, { top: 0, height: 0 });
		layOut(hidden, { parent: null });
		controlsIn(playerOf(146, root), { top: 0, height: 146 });
		// The last group is the one ui-sdk binds.
		const detach = reach.attachControls(hidden);
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("116px");
		expect(observed).toContain(bottom);

		// The others still count when one goes.
		wrapped.remove();
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("72px");
		expect(observed).not.toContain(wrapped);

		detach();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("");
	});

	it("clears what it wrote when the player lets go of its root before its controls", () => {
		const { resize } = stubResizeObserver();
		const root = playerOf(450);
		const reach = createControlsReach();
		const detachRoot = reach.attachRoot(root);
		const detachControls = reach.attachControls(controlsIn(root, { top: 346, height: 104 }));
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("72px");
		detachRoot();
		detachControls();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("");
	});

	it("leaves the stylesheet's fallbacks without a ResizeObserver", () => {
		vi.stubGlobal("ResizeObserver", undefined);
		const root = playerOf(450);
		const reach = createControlsReach();
		reach.attachRoot(root)();
		reach.attachControls(controlsIn(root, { top: 346, height: 104 }))();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("");
	});

	it("is written on the player for its controls part, and cleared when it unmounts", () => {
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
			expect(observed).toContain(view.root);
			Object.defineProperty(view.root, "clientHeight", { configurable: true, value: 450 });
			controls.style.paddingTop = "32px";
			layOut(controls, { top: 346, height: 104, parent: view.root });
			resize();
			expect(view.root.style.getPropertyValue(CONTROLS_REACH)).toBe("72px");
		} finally {
			view.unmount();
		}
		expect(view.root.style.getPropertyValue(CONTROLS_REACH)).toBe("");
	});
});
