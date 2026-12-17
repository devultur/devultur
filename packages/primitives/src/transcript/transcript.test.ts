// @vitest-environment jsdom
// The transcript primitive with the lines and time it's given: marking, seeking, scrolling, and what an agent sees.
// Following a player is in transcript-player.test.ts.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createAgent } from "@ui-sdk/core/agent";
import { checkServer, mount } from "@ui-sdk/core/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { VttCue } from "../vtt-parser";
import { createTranscriptController, FOLLOW_PAUSE_MS, transcript } from "./transcript";

const LINES: VttCue[] = [
	{ start: 0, end: 4, text: "Hola" },
	{ start: 4, end: 9, text: "<i>mundo</i> &amp; más" },
	{ start: 65, end: 70, text: "Adiós" },
];
const MARKUP = `<root><cue value="0"></cue><cue value="1"></cue><cue value="2"></cue></root>`;
type Mounted = { root: HTMLElement; part: (slot: "root" | "cue", key?: string) => HTMLElement | undefined };

const isActive = (view: Mounted, index: number) => view.part("cue", String(index))?.hasAttribute("data-active");

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	document.body.innerHTML = "";
});

describe("transcript on its own", () => {
	it("marks the line playing at the time it's given, and shows each line as plain text", async () => {
		const view = mount(transcript, { cues: LINES, currentTime: 5 }, MARKUP);
		try {
			expect(view.root.getAttribute("aria-label")).toBe("Transcript");
			expect(isActive(view, 1)).toBe(true);
			expect(view.root.getAttribute("role")).toBe("listbox");
			expect(view.part("cue", "1")?.getAttribute("role")).toBe("option");
			expect(view.part("cue", "1")?.getAttribute("aria-selected")).toBe("true");
			expect(view.part("cue", "0")?.getAttribute("aria-selected")).toBe("false");
			expect(isActive(view, 0)).toBe(false);
			expect(view.state.active).toBe(1);
		} finally {
			view.unmount();
		}
	});

	it("marks the line that started last when lines overlap", () => {
		const overlapping = [
			{ start: 0, end: 6, text: "A" },
			{ start: 4, end: 8, text: "B" },
		];
		const view = mount(
			transcript,
			{ cues: overlapping, currentTime: 5 },
			`<root><cue value="0"></cue><cue value="1"></cue></root>`,
		);
		try {
			expect(view.state.active).toBe(1);
		} finally {
			view.unmount();
		}
	});

	it("seeks to a line when it's chosen, and marks it right away", async () => {
		const onSeek = vi.fn();
		const view = mount(transcript, { cues: LINES, currentTime: 0, onSeek }, MARKUP);
		try {
			await view.click(view.part("cue", "2") as HTMLElement);
			expect(onSeek).toHaveBeenCalledWith(65);
			expect(isActive(view, 2)).toBe(true);
		} finally {
			view.unmount();
		}
	});

	it("is one Tab stop, on the line playing, and the arrows move between lines", async () => {
		const onSeek = vi.fn();
		const view = mount(transcript, { cues: LINES, currentTime: 5, onSeek }, MARKUP);
		try {
			expect(view.root.getAttribute("tabindex")).toBe("-1");
			const stops = [0, 1, 2].filter((index) => view.part("cue", String(index))?.getAttribute("tabindex") === "0");
			expect(stops).toEqual([1]);

			await view.keys("Tab");
			expect(document.activeElement).toBe(view.part("cue", "1"));
			await view.keys("ArrowDown");
			expect(document.activeElement).toBe(view.part("cue", "2"));
			await view.keys("Home");
			expect(document.activeElement).toBe(view.part("cue", "0"));
			expect(onSeek).not.toHaveBeenCalled();

			await view.keys("Enter");
			expect(onSeek).toHaveBeenCalledWith(0);
		} finally {
			view.unmount();
		}
	});

	it("keeps its Tab stop on the line playing until focus comes in, then on the line focused until it leaves", async () => {
		const controller = createTranscriptController();
		const view = mount(transcript, { cues: LINES, currentTime: 5, controller }, MARKUP);
		const stops = () => [0, 1, 2].filter((index) => view.part("cue", String(index))?.getAttribute("tabindex") === "0");
		try {
			controller.seekToCue(2);
			await view.settle();
			expect(stops()).toEqual([2]);

			await view.keys("Tab");
			await view.keys("ArrowUp");
			controller.seekToCue(0);
			await view.settle();
			expect(stops()).toEqual([1]);

			(document.activeElement as HTMLElement).blur();
			await view.settle();
			expect(stops()).toEqual([0]);
		} finally {
			view.unmount();
		}
	});

	it("puts its Tab stop on the first line while none is playing", () => {
		const view = mount(transcript, { cues: LINES, currentTime: 100 }, MARKUP);
		try {
			expect(view.state.active).toBe(-1);
			expect(view.part("cue", "0")?.getAttribute("tabindex")).toBe("0");
		} finally {
			view.unmount();
		}
	});

	it("refuses a line that isn't there, naming the ones that are", () => {
		const controller = createTranscriptController();
		const view = mount(transcript, { cues: LINES, controller }, MARKUP);
		try {
			expect(() => controller.seekToCue(3)).toThrow("No line 3. Lines: 0 to 2.");
			expect(() => controller.seekToCue(1.5)).toThrow("No line 1.5.");
		} finally {
			view.unmount();
		}
	});

	it("renders on the server without reading browser globals", () => {
		const html = checkServer(transcript, { cues: LINES, currentTime: 5 }, MARKUP);
		expect(html).toContain('aria-label="Transcript"');
		expect(html).toContain('aria-selected="true"');
		// One Tab stop, on the line playing.
		expect(html.match(/tabindex="0"/g)).toHaveLength(1);
	});

	it("is styled only through parts it has", () => {
		const css = readFileSync(join(import.meta.dirname, "../styles.css"), "utf8");
		const styled = new Set([...css.matchAll(/data-slot="(transcript[a-z-]*)"/g)].map(([, slot]) => slot));
		const parts = Object.keys(transcript.slots).map((slot) => (slot === "root" ? "transcript" : `transcript-${slot}`));

		expect(styled.size).toBe(2);
		for (const slot of styled) expect(parts, `styles.css styles ${slot}`).toContain(slot);
	});
});

describe("transcript scrolling", () => {
	// jsdom lays nothing out: the transcript is 100 px tall, the first two lines in view, the third far below.
	function layOut(view: Mounted) {
		const scrollTo = vi.fn();
		Object.assign(view.root, { scrollTo });
		view.root.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 200, height: 100 });
		for (const [index, top] of [0, 20, 300].entries()) {
			const line = view.part("cue", String(index)) as HTMLElement;
			line.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: top, width: 200, height: 20 });
		}
		return scrollTo;
	}

	it("brings the line playing into view inside the transcript, centered", async () => {
		const controller = createTranscriptController();
		const view = mount(transcript, { cues: LINES, currentTime: 0, controller }, MARKUP);
		try {
			const scrollTo = layOut(view);
			controller.seekToCue(1);
			await view.settle();
			expect(scrollTo).not.toHaveBeenCalled();

			controller.seekToCue(2);
			await view.settle();
			expect(scrollTo).toHaveBeenCalledWith({ top: 260, behavior: "smooth" });
		} finally {
			view.unmount();
		}
	});

	it("leaves the view where the viewer scrolled it for a while", async () => {
		const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
		const controller = createTranscriptController();
		const view = mount(transcript, { cues: LINES, currentTime: 0, controller }, MARKUP);
		try {
			const scrollTo = layOut(view);
			view.root.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
			controller.seekToCue(2);
			await view.settle();
			expect(scrollTo).not.toHaveBeenCalled();

			now.mockReturnValue(1_000_000 + FOLLOW_PAUSE_MS);
			controller.seekToCue(0);
			controller.seekToCue(2);
			await view.settle();
			expect(scrollTo).toHaveBeenCalledOnce();
		} finally {
			view.unmount();
		}
	});

	it.each([
		["focus moves into the lines", () => new FocusEvent("focusin", { bubbles: true })],
		["a key is pressed on a line", () => new KeyboardEvent("keydown", { key: "PageDown", bubbles: true })],
	])("leaves the view where it is for a while when %s", async (_case, event) => {
		const controller = createTranscriptController();
		const view = mount(transcript, { cues: LINES, currentTime: 0, controller }, MARKUP);
		try {
			const scrollTo = layOut(view);
			view.part("cue", "0")?.dispatchEvent(event());
			controller.seekToCue(2);
			await view.settle();
			expect(scrollTo).not.toHaveBeenCalled();
		} finally {
			view.unmount();
		}
	});

	it("brings the line playing into view as it mounts, without gliding", async () => {
		const view = mount(transcript, { cues: LINES, currentTime: 66 }, MARKUP);
		try {
			const scrollTo = layOut(view);
			await view.settle();
			expect(scrollTo).toHaveBeenCalledWith({ top: 260, behavior: "auto" });
		} finally {
			view.unmount();
		}
	});

	it("jumps instead of gliding for someone who prefers reduced motion", async () => {
		vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" }));
		const controller = createTranscriptController();
		const view = mount(transcript, { cues: LINES, currentTime: 0, controller }, MARKUP);
		try {
			const scrollTo = layOut(view);
			controller.seekToCue(2);
			await view.settle();
			expect(scrollTo).toHaveBeenLastCalledWith({ top: 260, behavior: "auto" });
		} finally {
			view.unmount();
		}
	});

	it("sets the scroll position where the DOM can't scroll smoothly", async () => {
		const controller = createTranscriptController();
		const view = mount(transcript, { cues: LINES, currentTime: 0, controller }, MARKUP);
		try {
			layOut(view);
			Object.assign(view.root, { scrollTo: undefined });
			let scrolledTo = 0;
			Object.defineProperty(view.root, "scrollTop", {
				get: () => 0,
				set: (top: number) => {
					scrolledTo = top;
				},
			});
			controller.seekToCue(2);
			await view.settle();
			expect(scrolledTo).toBe(260);
		} finally {
			view.unmount();
		}
	});

	it("listens to wheel and touch scrolling passively, so they never wait on it, and stops when it goes", () => {
		const listen = vi.spyOn(HTMLElement.prototype, "addEventListener");
		const unlisten = vi.spyOn(HTMLElement.prototype, "removeEventListener");
		const view = mount(transcript, { cues: LINES }, MARKUP);
		const isScroll = ([type]: unknown[]) => type === "wheel" || type === "touchmove";
		const scrolling = listen.mock.calls.filter(isScroll);
		expect(scrolling.map(([type, , options]) => [type, options])).toEqual([
			["wheel", { passive: true }],
			["touchmove", { passive: true }],
		]);

		view.unmount();
		expect(unlisten.mock.calls.filter(isScroll).map(([type, handler]) => [type, handler])).toEqual(
			scrolling.map(([type, handler]) => [type, handler]),
		);
	});

	it("leaves the view alone after a press on it, like dragging its scrollbar", async () => {
		const controller = createTranscriptController();
		const view = mount(transcript, { cues: LINES, currentTime: 0, controller }, MARKUP);
		try {
			const scrollTo = layOut(view);
			view.root.dispatchEvent(new Event("pointerdown", { bubbles: true }));
			controller.seekToCue(2);
			await view.settle();
			expect(scrollTo).not.toHaveBeenCalled();
		} finally {
			view.unmount();
		}
	});
});

describe("transcript with an agent", () => {
	it("shows an agent the lines and the one playing, and seeks when asked", async () => {
		const agent = createAgent();
		const onSeek = vi.fn();
		const view = mount(transcript, { cues: LINES, currentTime: 5, onSeek }, MARKUP);
		try {
			const [lines] = agent.snapshot().filter((component) => component.component === "transcript");
			expect(lines).toMatchObject({
				label: "Transcript",
				actions: ["seekToCue"],
				active: 1,
				items: [
					{ value: "0", label: "0:00 Hola" },
					{ value: "1", label: "0:04 mundo & más" },
					{ value: "2", label: "1:05 Adiós" },
				],
			});

			const byLabel = await agent.act({ steps: [{ ref: "Transcript", action: "seekToCue", args: ["1:05 Adiós"] }] });
			expect(byLabel).toMatchObject({ ok: true });
			expect(onSeek).toHaveBeenLastCalledWith(65);
			const byIndex = await agent.act({ steps: [{ ref: "Transcript", action: "seekToCue", args: [0] }] });
			expect(byIndex).toMatchObject({ ok: true });
			expect(onSeek).toHaveBeenLastCalledWith(0);
			// The value the snapshot lists, as text.
			const byValue = await agent.act({ steps: [{ ref: "Transcript", action: "seekToCue", args: ["1"] }] });
			expect(byValue).toMatchObject({ ok: true });
			expect(onSeek).toHaveBeenLastCalledWith(4);
		} finally {
			view.unmount();
		}
	});

	it("counts the lines of a long transcript instead of listing them in every snapshot", () => {
		const agent = createAgent();
		const many = Array.from({ length: 40 }, (_, index) => ({ start: index, end: index + 1, text: `Line ${index}` }));
		const view = mount(transcript, { cues: many, currentTime: 0 }, "<root></root>");
		try {
			const [lines] = agent.snapshot().filter((component) => component.component === "transcript");
			expect(lines).toMatchObject({ more: 40 });
			expect(lines).not.toHaveProperty("items");
		} finally {
			view.unmount();
		}
	});
});
