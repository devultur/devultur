// @vitest-environment jsdom
// The transcript following a player through its controller: which captions it shows, from which file, and what
// happens as the player's captions, time and presence change.
import { mount } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubMediaPlayback } from "../video-player/jsdom-media";
import { createVideoPlayerController, videoPlayer } from "../video-player/video-player";
import { transcript } from "./transcript";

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

// Each request waits until the test answers it.
function stubSlowFetch() {
	const pending = new Map<string, (response: Response) => void>();
	vi.stubGlobal("fetch", (url: string) => new Promise<Response>((resolve) => pending.set(url, resolve)));
	return (url: string, status = 200) => {
		const locale = url.includes("/es.vtt") ? "es" : "en";
		pending.get(url)?.(new Response(status === 200 ? VTT_BY_LOCALE[locale] : "", { status }));
	};
}

type Mounted = { root: HTMLElement; part: (slot: "root" | "cue", key?: string) => HTMLElement | undefined };

const isActive = (view: Mounted, index: number) => view.part("cue", String(index))?.hasAttribute("data-active");
const texts = (view: { state: { cues: { text: string }[] } }) => view.state.cues.map((cue) => cue.text);

beforeEach(stubMediaPlayback);

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	document.body.innerHTML = "";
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
			player.setCaption("es");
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
		player.setCaption("es");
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

			player.setCaption("en");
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

	it("is busy while its file loads", async () => {
		const answer = stubSlowFetch();
		const { shown, lines } = mountBoth({ locale: "en" });
		try {
			expect(lines.root.getAttribute("aria-busy")).toBe("true");
			expect(lines.root.hasAttribute("data-loading")).toBe(true);

			answer("https://cdn.example.com/en.vtt");
			await lines.settle();
			expect(lines.root.hasAttribute("aria-busy")).toBe(false);
			expect(texts(lines)).toEqual(["Hello", "world"]);
		} finally {
			lines.unmount();
			shown.unmount();
		}
	});

	it("shows a track once the player shows it, after its own load of the file failed", async () => {
		let isFirst = true;
		vi.stubGlobal("fetch", async () => {
			const status = isFirst ? 500 : 200;
			isFirst = false;
			return new Response(status === 200 ? VTT_BY_LOCALE.es : "", { status });
		});
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const { player, shown, lines } = mountBoth();
		try {
			await lines.settle();
			expect(texts(lines)).toEqual([]);

			player.setCaption("es");
			await shown.settle();
			await lines.settle();
			expect(texts(lines)).toEqual(["Hola", "mundo"]);
		} finally {
			lines.unmount();
			shown.unmount();
		}
	});

	it("keeps focus across a cached switch and retains the lines when captions turn off", async () => {
		stubVttFetch();
		const { player, shown, lines } = mountBoth();
		try {
			await lines.settle();
			await player.cuesFor("en");
			const second = lines.part("cue", "1") as HTMLElement;
			second.focus();
			player.setCaption("en");
			await shown.settle();
			expect(document.activeElement).toBe(second);
			player.setCaption(null);
			await lines.settle();

			expect(lines.state.locale).toBe("en");
			expect(texts(lines)).toEqual(["Hello", "world"]);
		} finally {
			lines.unmount();
			shown.unmount();
		}
	});

	it("keeps the lines of a player that left, and follows the next one on the same controller", async () => {
		stubVttFetch();
		const { player, shown, lines } = mountBoth();
		try {
			player.setCaption("es");
			await shown.settle();
			shown.unmount();
			expect(texts(lines)).toEqual(["Hola", "mundo"]);
			expect(() => lines.api.seekToCue(0)).toThrow("The transcript's player isn't on the page: nothing to seek.");

			const next = mount(videoPlayer, { src: SRC, captions: [CAPTIONS[1]], controller: player }, PLAYER_MARKUP);
			await next.settle();
			await lines.settle();
			expect(texts(lines)).toEqual(["Hello", "world"]);
			next.unmount();
		} finally {
			lines.unmount();
		}
	});

	it("does nothing when a line is pressed after its player left, rather than throwing", async () => {
		stubVttFetch();
		const errors: unknown[] = [];
		const onError = (event: ErrorEvent) => errors.push(event.error);
		window.addEventListener("error", onError);
		const { player, shown, lines } = mountBoth();
		try {
			player.setCaption("es");
			await shown.settle();
			shown.unmount();
			await lines.click(lines.part("cue", "1") as HTMLElement);

			expect(errors).toEqual([]);
			expect(isActive(lines, 1)).toBe(false);
		} finally {
			window.removeEventListener("error", onError);
			lines.unmount();
		}
	});

	it("shows no lines while its player hasn't come", () => {
		const waiting = mount(transcript, { player: createVideoPlayerController() }, "<root></root>");
		expect(waiting.state).toMatchObject({ cues: [], locale: null, active: -1, isLoading: false });
		waiting.unmount();
	});

	it("drops a load still on the way when it unmounts", async () => {
		const answer = stubSlowFetch();
		const { shown, lines } = mountBoth({ locale: "en" });
		lines.unmount();
		answer("https://cdn.example.com/en.vtt");
		await shown.settle();

		expect(texts(lines)).toEqual([]);
		shown.unmount();
	});
});
