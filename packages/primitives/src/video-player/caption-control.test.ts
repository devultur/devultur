// @vitest-environment jsdom
// Which captions show when their files load out of order or fail, and what a cue's text becomes.
import { mount } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { plainCueText } from "./captions";
import { stubMediaPlayback } from "./jsdom-media";
import { createVideoPlayerController, type VideoPlayerOptions, videoPlayer } from "./video-player";

const CAPTIONS = [
	{ locale: "es", label: "Español", src: "https://cdn.example.com/es.vtt" },
	{ locale: "en", label: "English", src: "https://cdn.example.com/en.vtt" },
];
const vttSaying = (text: string) => `WEBVTT\n\n00:00:00.000 --> 00:00:10.000\n${text}\n`;

// Each request waits until the test answers it, in any order.
function stubSlowFetch() {
	const pending = new Map<string, (response: Response) => void>();
	const requested: string[] = [];
	vi.stubGlobal("fetch", (url: string) => {
		requested.push(url);
		return new Promise<Response>((resolve) => pending.set(url, resolve));
	});
	const answer = (url: string, response: Response) => pending.get(url)?.(response);
	return { requested, answer };
}

beforeEach(stubMediaPlayback);

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	document.body.innerHTML = "";
});

const mountPlayer = (options: Partial<VideoPlayerOptions> = {}) =>
	mount(
		videoPlayer,
		{ src: "https://cdn.example.com/clip.mp4", captions: CAPTIONS, ...options },
		'<root><video as="video"></video></root>',
	);

describe("caption files", () => {
	it("shows the track chosen last when an earlier choice's file arrives after it", async () => {
		const { answer } = stubSlowFetch();
		const view = mountPlayer();
		try {
			view.api.setCaption("es");
			view.api.setCaption("en");
			answer("https://cdn.example.com/en.vtt", new Response(vttSaying("Hello")));
			await view.settle();
			answer("https://cdn.example.com/es.vtt", new Response(vttSaying("Hola")));
			await view.settle();

			expect(view.state.caption).toBe("en");
			expect(view.state.cues.map((cue) => cue.text)).toEqual(["Hello"]);
		} finally {
			view.unmount();
		}
	});

	it("turns captions off when the file fails, and tries again the next time the track is chosen", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const { requested, answer } = stubSlowFetch();
		const onCaptionChange = vi.fn();
		const view = mountPlayer({ onCaptionChange });
		try {
			view.api.setCaption("es");
			answer("https://cdn.example.com/es.vtt", new Response("", { status: 404 }));
			await view.settle();
			expect(view.state.caption).toBeNull();
			expect(onCaptionChange.mock.calls.map(([caption, { reason }]) => [caption, reason])).toEqual([
				["es", "imperative"],
				[null, "media"],
			]);

			view.api.setCaption("es");
			expect(requested).toEqual(["https://cdn.example.com/es.vtt", "https://cdn.example.com/es.vtt"]);
		} finally {
			view.unmount();
		}
	});
});

describe("a track's cues for others, like a transcript", () => {
	it("gives them from the file its captions load, once for both", async () => {
		const { requested, answer } = stubSlowFetch();
		const view = mountPlayer();
		try {
			const cues = view.api.cuesFor("en");
			answer("https://cdn.example.com/en.vtt", new Response(vttSaying("Hello")));
			expect((await cues).map((cue) => cue.text)).toEqual(["Hello"]);

			view.api.setCaption("en");
			await view.settle();
			expect(view.state.cues.map((cue) => cue.text)).toEqual(["Hello"]);
			expect(requested).toEqual(["https://cdn.example.com/en.vtt"]);
		} finally {
			view.unmount();
		}
	});

	it("refuses a locale it has no captions in, naming the ones it has", async () => {
		stubSlowFetch();
		const view = mountPlayer();
		try {
			await expect(view.api.cuesFor("fr")).rejects.toThrow('No captions "fr"');
		} finally {
			view.unmount();
		}
	});

	it("sends the token and session header only for a track on the video's origin", async () => {
		const fetch = vi.fn(async () => new Response(vttSaying("Hi")));
		vi.stubGlobal("fetch", fetch);
		const tracks = [
			{ locale: "es", label: "Español", src: "https://cdn.example.com/es.vtt" },
			{ locale: "en", label: "English", src: "https://captions.elsewhere.example/en.vtt" },
		];
		const view = mount(
			videoPlayer,
			{ src: "https://cdn.example.com/clip.mp4", token: "secret", sessionSecret: "session", captions: tracks },
			'<root><video as="video"></video></root>',
		);
		try {
			await view.api.cuesFor("es");
			await view.api.cuesFor("en");
			expect(fetch.mock.calls).toEqual([
				["https://cdn.example.com/es.vtt?token=secret", { headers: { "X-Devultur-Session": "session" } }],
				["https://captions.elsewhere.example/en.vtt", { headers: undefined }],
			]);
		} finally {
			view.unmount();
		}
	});

	it("reads its state and follows its changes through a controller, once it's mounted", async () => {
		stubSlowFetch();
		const player = createVideoPlayerController();
		expect(player.getState()).toBeUndefined();
		const changes = vi.fn();
		const stop = player.subscribe(changes);
		const view = mount(
			videoPlayer,
			{ src: "https://cdn.example.com/clip.mp4", captions: CAPTIONS, controller: player },
			'<root><video as="video"></video></root>',
		);
		try {
			expect(player.getState()?.captions).toHaveLength(2);
			changes.mockClear();
			player.setCaption("en");
			expect(changes).toHaveBeenCalled();
			expect(player.getState()?.caption).toBe("en");
		} finally {
			stop();
			view.unmount();
		}
	});
});

describe("plainCueText", () => {
	it("drops WebVTT tags and decodes character references, as text", () => {
		expect(plainCueText("<v Ana>Tom &amp; <i>Jerry</i>")).toBe("Tom & Jerry");
		expect(plainCueText("x &lt; y &gt; z")).toBe("x < y > z");
		expect(plainCueText("&amp;lt;b&amp;gt;")).toBe("&lt;b&gt;");
		expect(plainCueText("&#38;lt;b&#38;gt;")).toBe("&lt;b&gt;");
		expect(plainCueText("&lt;script&gt;alert(1)&lt;/script&gt;")).toBe("<script>alert(1)</script>");
		expect(plainCueText("caf&#233; &#x2014; ok")).toBe("café — ok");
		expect(plainCueText("one\ntwo")).toBe("one\ntwo");
	});
});
