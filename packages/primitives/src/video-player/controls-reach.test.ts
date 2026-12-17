// @vitest-environment jsdom
import { mount } from "@ui-sdk/core/testing";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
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
	const root = parent.ownerDocument.createElement("div");
	root.dataset.slot = "video-player";
	Object.defineProperty(root, "clientHeight", { configurable: true, value: height });
	parent.append(root);
	return root;
}

function controlsIn(parent: HTMLElement, box: { top: number; height: number; offsetParent?: HTMLElement }) {
	const controls = parent.ownerDocument.createElement("div");
	controls.dataset.slot = "video-player-controls";
	controls.style.paddingTop = "32px";
	parent.append(controls);
	layOut(controls, { top: box.top, height: box.height, parent: box.offsetParent ?? parent });
	return controls;
}

// Every mutation reported, also the player's own: writing its style has it measured once more.
const settled = () => new Promise((resolve) => setTimeout(resolve));

// A wrapper of the app's own, laid out in the player.
function wrapperIn(root: HTMLElement, box: { top: number; height: number }) {
	const wrapper = root.ownerDocument.createElement("div");
	root.append(wrapper);
	layOut(wrapper, { ...box, parent: root });
	return wrapper;
}

afterEach(() => {
	vi.unstubAllGlobals();
	document.body.innerHTML = "";
});

describe("createControlsReach", () => {
	it("writes how far the controls reach up from the player's bottom edge, without their top padding", async () => {
		const { observed, options, resize } = stubResizeObserver();
		const root = playerOf(450);
		const reach = createControlsReach();
		onTestFinished(reach.attachRoot(root));
		// A bar floating 24px over the bottom edge: 104px tall, its top at 322.
		const controls = controlsIn(root, { top: 322, height: 104 });
		const detach = reach.attachControls(controls);
		expect([...observed]).toEqual([root, controls]);
		expect(options).toEqual([{ box: "border-box" }, { box: "border-box" }]);

		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("96px");

		// Gone from the player: counted again once it is, and the stylesheet's fallbacks apply.
		controls.remove();
		detach();
		await Promise.resolve();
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
		onTestFinished(reach.attachRoot(root));
		reach.attachControls(controls);
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("136px");
	});

	it("counts the lowest group with those stacked on it in the app's element, and the others again when one goes", () => {
		const { observed, resize } = stubResizeObserver();
		const root = playerOf(450);
		const reach = createControlsReach();
		onTestFinished(reach.attachRoot(root));
		const wrapper = wrapperIn(root, { top: 302, height: 148 });
		const bottom = controlsIn(wrapper, { top: 44, height: 104 });
		const upper = controlsIn(wrapper, { top: 0, height: 44 });
		// Never one laid out on its own as the player's child, however it meets them: a cluster over the middle with a
		// gap below it or resting on them, a column beside them, a title bar along the top. Nor a hidden one, one parked
		// below the bottom edge, or one rendered elsewhere.
		const cluster = controlsIn(root, { top: 160, height: 130 });
		const resting = controlsIn(root, { top: 226, height: 76 });
		const column = controlsIn(root, { top: 200, height: 250 });
		const topBar = controlsIn(root, { top: 0, height: 76 });
		const hidden = controlsIn(root, { top: 0, height: 0 });
		layOut(hidden, { parent: null });
		const parked = controlsIn(root, { top: 450, height: 104 });
		const portaled = controlsIn(document.body, { top: 474, height: 104 });
		reach.attachControls(bottom);
		const detachUpper = reach.attachControls(upper);
		for (const group of [cluster, resting, column, topBar, hidden, parked, portaled]) reach.attachControls(group);
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("116px");
		expect(observed).toContain(bottom);

		upper.remove();
		detachUpper();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("72px");
		expect(observed).not.toContain(upper);
	});

	it("reaches to the top of groups stacked along the bottom, a seek row over a row of buttons", () => {
		const { resize } = stubResizeObserver();
		const root = playerOf(360);
		const wrapper = wrapperIn(root, { top: 264, height: 96 });
		const reach = createControlsReach();
		onTestFinished(reach.attachRoot(root));
		// The buttons' row, and the seek row right above it with its own top padding, in the app's wrapper. Their
		// offsets round apart, so the seek row reads two pixels short of the buttons.
		reach.attachControls(controlsIn(wrapper, { top: 54, height: 42 }));
		reach.attachControls(controlsIn(wrapper, { top: 0, height: 52 }));
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("64px");
	});

	it("measures past the top border of an offset parent between a group and the player", () => {
		const { resize } = stubResizeObserver();
		const root = playerOf(360);
		const wrapper = wrapperIn(root, { top: 264, height: 96 });
		// The seek row in a positioned box of the app's own with a 4px top border, right over the buttons.
		const bordered = root.ownerDocument.createElement("div");
		wrapper.append(bordered);
		layOut(bordered, { top: 0, height: 52, parent: wrapper });
		Object.defineProperty(bordered, "clientTop", { configurable: true, value: 4 });
		const reach = createControlsReach();
		onTestFinished(reach.attachRoot(root));
		reach.attachControls(controlsIn(wrapper, { top: 52, height: 44 }));
		reach.attachControls(controlsIn(bordered, { top: 0, height: 48 }));
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("60px");
	});

	it("leaves a drawer parked at the bottom edge out, its offsets rounded a pixel short of it", () => {
		const { resize } = stubResizeObserver();
		const root = playerOf(361);
		const reach = createControlsReach();
		onTestFinished(reach.attachRoot(root));
		reach.attachControls(controlsIn(root, { top: 257, height: 104 }));
		reach.attachControls(controlsIn(root, { top: 360, height: 104 }));
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("72px");
	});

	it("measures again when an attribute moves a group without resizing anything: its style, class or the player's state", async () => {
		const { resize } = stubResizeObserver();
		const root = playerOf(450);
		const reach = createControlsReach();
		onTestFinished(reach.attachRoot(root));
		const controls = controlsIn(root, { top: 346, height: 104 });
		const detach = reach.attachControls(controls);
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("72px");

		// Measured again with nothing moved: the player's style, which is watched, stays untouched.
		const setProperty = vi.spyOn(root.style, "setProperty");
		resize();
		await Promise.resolve();
		expect(setProperty).not.toHaveBeenCalled();
		setProperty.mockRestore();

		// A bottom margin of the app's own raises it 48px; no box changes size.
		layOut(controls, { top: 298, height: 104, parent: root });
		controls.style.marginBottom = "48px";
		await Promise.resolve();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("120px");

		layOut(controls, { top: 346, height: 104, parent: root });
		controls.className = "flush";
		await Promise.resolve();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("72px");

		// A rule of the app's own on the player's state, `[data-started]`, raising the controls 24px.
		layOut(controls, { top: 322, height: 104, parent: root });
		root.dataset.started = "";
		await Promise.resolve();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("96px");

		// Let go: nothing is watched, and a later change writes nothing.
		detach();
		layOut(controls, { top: 298, height: 104, parent: root });
		controls.style.marginBottom = "48px";
		await Promise.resolve();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("");
	});

	it("measures again where a transition of the controls ends and as the window resizes, until the player lets go", () => {
		const { resize } = stubResizeObserver();
		const root = playerOf(450);
		const added = vi.spyOn(root, "addEventListener");
		const removed = vi.spyOn(root, "removeEventListener");
		const windowRemoved = vi.spyOn(window, "removeEventListener");
		const reach = createControlsReach();
		const detachRoot = reach.attachRoot(root);
		const controls = controlsIn(root, { top: 346, height: 104 });
		reach.attachControls(controls);
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("72px");

		// Eased 48px up: nothing resizes, and no attribute changes while it runs.
		layOut(controls, { top: 298, height: 104, parent: root });
		controls.dispatchEvent(new Event("transitionend", { bubbles: true }));
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("120px");

		// A media query of the app's own sets them back down as the window resizes, the player keeping its size.
		layOut(controls, { top: 346, height: 104, parent: root });
		window.dispatchEvent(new Event("resize"));
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("72px");

		detachRoot();
		expect(added).toHaveBeenCalledTimes(8);
		// Each with its capture flag: without it, the listener stays.
		expect(removed.mock.calls).toEqual(added.mock.calls);
		expect(windowRemoved).toHaveBeenCalledWith("resize", expect.any(Function));
		windowRemoved.mockRestore();
	});

	it.each([
		"transitionend",
		"transitioncancel",
		"animationend",
		"animationcancel",
		"pointerover",
		"pointerout",
		"focusin",
		"focusout",
	])("measures again on a %s in the controls, even one a control stops", (type) => {
		const { resize } = stubResizeObserver();
		const root = playerOf(450);
		const reach = createControlsReach();
		onTestFinished(reach.attachRoot(root));
		const controls = controlsIn(root, { top: 346, height: 104 });
		controls.addEventListener(type, (event) => event.stopPropagation());
		reach.attachControls(controls);
		resize();

		layOut(controls, { top: 298, height: 104, parent: root });
		controls.dispatchEvent(new Event(type, { bubbles: true }));
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("120px");
	});

	it("looks again every half a second for a move nothing tells of, until its controls or the player go", () => {
		vi.useFakeTimers();
		try {
			const { resize } = stubResizeObserver();
			const root = playerOf(450);
			const reach = createControlsReach();
			const detachRoot = reach.attachRoot(root);
			// No controls yet: nothing to look for.
			expect(vi.getTimerCount()).toBe(0);
			const controls = controlsIn(root, { top: 346, height: 104 });
			const detach = reach.attachControls(controls);
			resize();

			// Moved by `element.animate` with `fill: "forwards"`, say.
			layOut(controls, { top: 298, height: 104, parent: root });
			vi.advanceTimersByTime(500);
			expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("120px");
			expect(vi.getTimerCount()).toBe(1);

			detach();
			expect(vi.getTimerCount()).toBe(0);
			reach.attachControls(controls);
			expect(vi.getTimerCount()).toBe(1);
			detachRoot();
			expect(vi.getTimerCount()).toBe(0);
		} finally {
			vi.useRealTimers();
		}
	});

	it("stops looking once its frame leaves the page, the player still bound", () => {
		vi.useFakeTimers();
		try {
			stubResizeObserver();
			const frame = document.createElement("iframe");
			document.body.append(frame);
			const root = playerOf(450, (frame.contentDocument as Document).body);
			const reach = createControlsReach();
			onTestFinished(reach.attachRoot(root));
			reach.attachControls(controlsIn(root, { top: 346, height: 104 }));
			expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("72px");
			expect(vi.getTimerCount()).toBe(1);

			// Browsers take the window from a removed frame's document; jsdom leaves it.
			Object.defineProperty(frame.contentDocument as Document, "defaultView", { value: null });
			frame.remove();
			vi.advanceTimersByTime(500);
			expect(vi.getTimerCount()).toBe(0);
		} finally {
			vi.useRealTimers();
		}
	});

	it("follows what's beside the controls in the app's element, which keeps its own size", async () => {
		const { observed, resize } = stubResizeObserver();
		const root = playerOf(450);
		const wrapper = wrapperIn(root, { top: 250, height: 200 });
		const note = document.createElement("p");
		wrapper.append(note);
		const reach = createControlsReach();
		onTestFinished(reach.attachRoot(root));
		const controls = controlsIn(wrapper, { top: 48, height: 104 });
		const detach = reach.attachControls(controls);
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("120px");
		expect([...observed]).toEqual([root, controls, wrapper, note]);

		// Its own margin gone.
		layOut(controls, { top: 72, height: 104, parent: wrapper });
		note.style.margin = "0";
		await settled();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("96px");

		// Gone, as a transition on it ran, whose event an element out of the page keeps from the player.
		layOut(controls, { top: 96, height: 104, parent: wrapper });
		note.remove();
		await settled();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("72px");
		expect(observed).not.toContain(note);

		// Another coming in is followed from then on.
		const line = document.createElement("p");
		wrapper.append(line);
		await settled();
		expect(observed).toContain(line);

		detach();
		expect([...observed]).toEqual([root]);
	});

	it("leaves a row stacked by a margin as the player's own child, laid out on its own", () => {
		const { resize } = stubResizeObserver();
		const root = playerOf(360);
		const reach = createControlsReach();
		onTestFinished(reach.attachRoot(root));
		reach.attachControls(controlsIn(root, { top: 316, height: 44 }));
		const seekRow = controlsIn(root, { top: 264, height: 52 });
		seekRow.style.marginBottom = "44px";
		reach.attachControls(seekRow);
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("12px");
	});

	it("reaches a seek row a short player puts above its middle, but never a title bar touching it", () => {
		const { resize } = stubResizeObserver();
		const root = playerOf(203);
		const reach = createControlsReach();
		onTestFinished(reach.attachRoot(root));
		// A title bar alone, along the top: no stack.
		reach.attachControls(controlsIn(root, { top: 0, height: 23 }));
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("0px");

		// Two rows of buttons, and the seek row over them ending above the middle (101.5px), in the app's wrapper. One
		// title bar on the seek row, another 8px in from the top edge across it: laid out apart, so neither joins.
		const wrapper = wrapperIn(root, { top: 23, height: 180 });
		reach.attachControls(controlsIn(wrapper, { top: 60, height: 120 }));
		reach.attachControls(controlsIn(wrapper, { top: 0, height: 60 }));
		reach.attachControls(controlsIn(root, { top: 8, height: 40 }));
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("148px");
	});

	it("counts a lone group from the top edge, the controls filling a tiny player", () => {
		const { resize } = stubResizeObserver();
		const root = playerOf(120);
		const reach = createControlsReach();
		onTestFinished(reach.attachRoot(root));
		reach.attachControls(controlsIn(root, { top: 0, height: 120 }));
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("88px");
	});

	it("counts the bar along the bottom, not a rail down the side ending with it, whichever comes first", () => {
		const { resize } = stubResizeObserver();
		const root = playerOf(360);
		const reach = createControlsReach();
		onTestFinished(reach.attachRoot(root));
		// Rounded apart, the rail reads a pixel lower than the bar.
		reach.attachControls(controlsIn(root, { top: 0, height: 360 }));
		const bar = controlsIn(root, { top: 255, height: 104 });
		reach.attachControls(bar);
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("73px");

		// The bar floating 24px over the bottom edge, beside the rail reaching it.
		layOut(bar, { top: 232, height: 104, parent: root });
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("96px");
	});

	it("measures a player in a frame, whose elements are the frame window's", () => {
		const { resize } = stubResizeObserver();
		const frame = document.createElement("iframe");
		document.body.append(frame);
		const frameDocument = frame.contentDocument as Document;
		const root = playerOf(450, frameDocument.body);
		const controls = controlsIn(root, { top: 346, height: 104 });
		expect(controls instanceof HTMLElement).toBe(false);
		const reach = createControlsReach();
		onTestFinished(reach.attachRoot(root));
		reach.attachControls(controls);
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("72px");
	});

	it("counts a group hidden with visibility, since it can show again without a resize", () => {
		const { resize } = stubResizeObserver();
		const root = playerOf(450);
		const reach = createControlsReach();
		onTestFinished(reach.attachRoot(root));
		const controls = controlsIn(root, { top: 346, height: 104 });
		controls.style.visibility = "hidden";
		reach.attachControls(controls);
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("72px");
	});

	it("keeps what it wrote while the player is hidden, and writes nothing for one mounted hidden", () => {
		const { resize } = stubResizeObserver();
		const root = playerOf(0);
		const reach = createControlsReach();
		onTestFinished(reach.attachRoot(root));
		const controls = controlsIn(root, { top: 0, height: 0 });
		layOut(controls, { parent: null });
		reach.attachControls(controls);
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("");

		// Shown: laid out, and resized.
		Object.defineProperty(root, "clientHeight", { configurable: true, value: 450 });
		layOut(controls, { top: 346, height: 104, parent: root });
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("72px");

		// Hidden again (a tab away): the caption keeps its place for when it's back.
		Object.defineProperty(root, "clientHeight", { configurable: true, value: 0 });
		layOut(controls, { parent: null });
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("72px");
	});

	it("watches the elements between a group and the player, which can move it without resizing it", () => {
		const { observed, resize } = stubResizeObserver();
		const root = playerOf(450);
		const wrapper = document.createElement("div");
		root.append(wrapper);
		layOut(wrapper, { top: 314, height: 136, parent: root });
		const controls = controlsIn(wrapper, { top: 0, height: 104 });
		const reach = createControlsReach();
		onTestFinished(reach.attachRoot(root));
		reach.attachControls(controls);
		expect(observed).toContain(wrapper);

		// A line of the app's own appears under the controls: the wrapper grows, they move up.
		layOut(wrapper, { top: 250, height: 200, parent: root });
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("168px");
	});

	it("measures a group rendered as another part, which gives it its own slot", () => {
		const { resize } = stubResizeObserver();
		const root = playerOf(450);
		const reach = createControlsReach();
		onTestFinished(reach.attachRoot(root));
		const toolbar = controlsIn(root, { top: 346, height: 104 });
		toolbar.dataset.slot = "toolbar";
		reach.attachControls(toolbar);
		resize();
		expect(root.style.getPropertyValue(CONTROLS_REACH)).toBe("72px");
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
