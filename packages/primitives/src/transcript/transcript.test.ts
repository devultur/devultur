// @vitest-environment jsdom
// The transcript primitive on its own (lines and time given) and following a player through its controller.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createAgent } from "@ui-sdk/core/agent";
import { checkServer, mount } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubMediaPlayback } from "../video-player/jsdom-media";
import { createVideoPlayerController, videoPlayer } from "../video-player/video-player";
import type { VttCue } from "../vtt-parser";
import { createTranscriptController, FOLLOW_PAUSE_MS, transcript } from "./transcript";

const LINES: VttCue[] = [
	{ start: 0, end: 4, text: "Hola" },
	{ start: 4, end: 9, text: "<i>mundo</i> &amp; más" },
	{ start: 65, end: 70, text: "Adiós" },
];
const MARKUP = `<root><cue value="0"></cue><cue value="1"></cue><cue value="2"></cue></root>`;
const SRC = "https://cdn.example.com/v1/media/public/video/v1/clip.mp4";
const CAPTIONS = [
	{ locale: "es", label: "Español", src: "https://cdn.example.com/es.vtt" },
	{ locale: "en", label: "English", src: "https://cdn.example.com/en.vtt" },
];
const VTT_BY_LOCALE: Record<string, string> = {
	es: "WEBVTT\n\n00:00:00.000 --> 00:00:04.000\nHola\n\n00:00:04.000 --> 00:00:09.000\nmundo\n",
	en: "WEBVTT\n\n00:00:00.000 --> 00:00:04.000\nHello\n\n00:00:04.000 --> 00:00:09.000\nworld\n",
};

function stubVttFetch() {
	const urls: string[] = [];
	vi.stubGlobal("fetch", async (url: string) => {
		urls.push(url);
		const locale = url.includes("/es.vtt") ? "es" : "en";
		return new Response(VTT_BY_LOCALE[locale], { status: 200 });
	});
	return urls;
}

type Mounted = { root: HTMLElement; part: (slot: "root" | "cue", key?: string) => HTMLElement | undefined };

const isActive = (view: Mounted, index: number) => view.part("cue", String(index))?.hasAttribute("data-active");

beforeEach(stubMediaPlayback);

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
			expect(view.part("cue", "1")?.getAttribute("aria-current")).toBe("true");
			expect(isActive(view, 0)).toBe(false);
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
		expect(html).toContain('aria-current="true"');
	});

	it("is styled only through parts it has", () => {
		const css = readFileSync(join(import.meta.dirname, "../styles.css"), "utf8");
		const styled = new Set([...css.matchAll(/data-slot="(transcript[a-z-]*)"/g)].map(([, slot]) => slot));
		const parts = Object.keys(transcript.slots).map((slot) => (slot === "root" ? "transcript" : `transcript-${slot}`));

		expect(styled.size).toBe(2);
		for (const slot of styled) expect(parts, `styles.css styles ${slot}`).toContain(slot);
	});
});

describe("transcript following a player", () => {
	const PLAYER_MARKUP = `<root><video as="video"></video></root>`;

	function mountBoth(options: { locale?: string } = {}) {
		const player = createVideoPlayerController();
		const shown = mount(videoPlayer, { src: SRC, captions: CAPTIONS, controller: player }, PLAYER_MARKUP);
		const lines = mount(transcript, { player, ...options }, `<root><cue value="0"></cue><cue value="1"></cue></root>`);
		const video = shown.part("video") as HTMLVideoElement;
		return { player, shown, lines, video };
	}

	it("shows the captions the player shows, from the file the player loaded", async () => {
		const urls = stubVttFetch();
		const { player, shown, lines } = mountBoth();
		try {
			player.setCaptions("es");
			await shown.settle();
			await lines.settle();

			expect(lines.state).toMatchObject({ locale: "es", cues: [{ text: "Hola" }, { text: "mundo" }] });
			expect(urls).toEqual(["https://cdn.example.com/es.vtt"]);
		} finally {
			lines.unmount();
			shown.unmount();
		}
	});

	it("shows captions already showing right away, without loading them", async () => {
		stubVttFetch();
		const player = createVideoPlayerController();
		const shown = mount(videoPlayer, { src: SRC, captions: CAPTIONS, controller: player }, PLAYER_MARKUP);
		player.setCaptions("es");
		await shown.settle();
		const lines = mount(transcript, { player }, `<root><cue value="0"></cue></root>`);
		try {
			expect(lines.state).toMatchObject({ isLoading: false, locale: "es" });
			expect(lines.state.cues).toHaveLength(2);
		} finally {
			lines.unmount();
			shown.unmount();
		}
	});

	it("shows no lines for a locale the player has no captions in", async () => {
		const urls = stubVttFetch();
		const { shown, lines } = mountBoth({ locale: "fr" });
		try {
			await lines.settle();
			expect(lines.state).toMatchObject({ cues: [], locale: null, isLoading: false });
			expect(urls).toEqual([]);
		} finally {
			lines.unmount();
			shown.unmount();
		}
	});

	it("loads another locale's lines once, sharing the file with the player's captions", async () => {
		const urls = stubVttFetch();
		const { player, shown, lines } = mountBoth({ locale: "en" });
		try {
			await lines.settle();
			expect(lines.state).toMatchObject({ locale: "en", cues: [{ text: "Hello" }, { text: "world" }] });

			player.setCaptions("en");
			await shown.settle();
			expect(urls).toEqual(["https://cdn.example.com/en.vtt"]);
		} finally {
			lines.unmount();
			shown.unmount();
		}
	});

	it("marks the line playing as the video plays, and seeks the video to a line chosen", async () => {
		stubVttFetch();
		const { shown, lines, video } = mountBoth({ locale: "es" });
		try {
			await lines.settle();
			video.currentTime = 5;
			video.dispatchEvent(new Event("timeupdate"));
			expect(isActive(lines, 1)).toBe(true);

			await lines.click(lines.part("cue", "0") as HTMLElement);
			expect(video.currentTime).toBe(0);
			expect(isActive(lines, 0)).toBe(true);
		} finally {
			lines.unmount();
			shown.unmount();
		}
	});

	it("follows a player that comes after it", async () => {
		stubVttFetch();
		const player = createVideoPlayerController();
		const lines = mount(transcript, { player, locale: "es" }, `<root><cue value="0"></cue></root>`);
		const shown = mount(videoPlayer, { src: SRC, captions: CAPTIONS, controller: player }, PLAYER_MARKUP);
		try {
			await lines.settle();
			expect(lines.state.cues).toHaveLength(2);
		} finally {
			lines.unmount();
			shown.unmount();
		}
	});

	it("tries a file that failed once per track, not on every frame", async () => {
		const urls: string[] = [];
		vi.stubGlobal("fetch", async (url: string) => {
			urls.push(url);
			return new Response("", { status: 404 });
		});
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const { shown, lines, video } = mountBoth({ locale: "es" });
		try {
			await lines.settle();
			for (const seconds of [1, 2, 3]) {
				video.currentTime = seconds;
				video.dispatchEvent(new Event("timeupdate"));
			}
			await lines.settle();

			expect(urls).toEqual(["https://cdn.example.com/es.vtt"]);
			expect(lines.state).toMatchObject({ cues: [], isLoading: false });
		} finally {
			lines.unmount();
			shown.unmount();
		}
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
				cues: expect.arrayContaining([expect.objectContaining({ text: "Adiós" })]),
			});

			const result = await agent.act({ steps: [{ ref: "Transcript", action: "seekToCue", args: [2] }] });
			expect(result).toMatchObject({ ok: true });
			expect(onSeek).toHaveBeenCalledWith(65);
		} finally {
			view.unmount();
		}
	});
});
