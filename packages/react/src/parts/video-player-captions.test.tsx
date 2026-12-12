// @vitest-environment jsdom
// Captions across renders: tracks passed again, new credentials, and tracks that arrive after the player.

import { act, cleanup, render } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VideoPlayer, VideoPlayerCaption, VideoPlayerVideo } from "./video-player";

const SRC = "https://cdn.example.com/clip.mp4";
const VTT = "WEBVTT\n\n00:00:00.000 --> 00:00:10.000\nHola\n";
const tracksFor = (version = 1) => [
	{ locale: "es", label: "Español", src: `https://cdn.example.com/es.vtt?v=${version}` },
	{ locale: "en", label: "English", src: `https://cdn.example.com/en.vtt?v=${version}` },
];

let requested: string[] = [];

beforeEach(() => {
	requested = [];
	HTMLMediaElement.prototype.load = () => {};
	vi.stubGlobal("fetch", async (url: string) => {
		requested.push(url);
		return new Response(VTT, { status: 200 });
	});
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

function Player(props: Partial<React.ComponentProps<typeof VideoPlayer>>) {
	return (
		<VideoPlayer src={SRC} {...props}>
			<VideoPlayerVideo />
			<VideoPlayerCaption />
		</VideoPlayer>
	);
}

describe("video player captions across renders", () => {
	it("keeps the file it loaded when the same tracks come in a new array, as with an inline map", async () => {
		const view = render(<Player captions={tracksFor()} defaultCaption="es" />);
		await act(settle);
		view.rerender(<Player captions={tracksFor()} defaultCaption="es" />);
		view.rerender(<Player captions={tracksFor()} defaultCaption="es" />);
		await act(settle);

		expect(requested).toEqual(["https://cdn.example.com/es.vtt?v=1"]);
	});

	it("loads a file again when its URL changes, and keeps a loaded one through a new token", async () => {
		const view = render(<Player captions={tracksFor(1)} defaultCaption="es" token="first" />);
		await act(settle);
		view.rerender(<Player captions={tracksFor(2)} defaultCaption="es" token="first" />);
		await act(settle);
		view.rerender(<Player captions={tracksFor(2)} defaultCaption="es" token="second" />);
		await act(settle);
		expect(view.container.querySelector("[data-slot='video-player-caption']")?.textContent).toBe("Hola");

		expect(requested).toEqual([
			"https://cdn.example.com/es.vtt?v=1&token=first",
			"https://cdn.example.com/es.vtt?v=2&token=first",
		]);
	});

	it("sends the token only with tracks on the source's own origin", async () => {
		const tracks = [
			{ locale: "es", label: "Español", src: "https://cdn.example.com/es.vtt" },
			{ locale: "en", label: "English", src: "https://captions.elsewhere.example/en.vtt" },
		];
		render(<Player captions={tracks} defaultCaption="en" token="viewer-token" />);
		await act(settle);

		expect(requested).toEqual(["https://captions.elsewhere.example/en.vtt"]);
	});

	it("turns captions off when their track is no longer offered, and says so", async () => {
		const onCaptionChange = vi.fn();
		const view = render(<Player captions={tracksFor()} defaultCaption="en" onCaptionChange={onCaptionChange} />);
		await act(settle);
		expect(view.container.querySelector("[data-slot='video-player-caption']")?.textContent).toBe("Hola");

		view.rerender(<Player captions={tracksFor().slice(0, 1)} defaultCaption="en" onCaptionChange={onCaptionChange} />);
		await act(settle);
		expect(onCaptionChange).toHaveBeenCalledWith(null, expect.objectContaining({ reason: "media" }));
		expect(view.container.querySelector("[data-slot='video-player-caption']")).toBeNull();
	});

	it("leaves `defaultCaption` aside while `caption` controls the captions", async () => {
		// ui-sdk warns about passing both in development; the controlled one wins.
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const view = render(<Player captions={tracksFor()} caption={null} defaultCaption="es" />);
		await act(settle);

		expect(requested).toEqual([]);
		expect(view.container.querySelector("[data-slot='video-player-caption']")).toBeNull();
	});

	it("shows the default captions once their track arrives, after the player", async () => {
		const view = render(<Player defaultCaption="es" />);
		await act(settle);
		expect(requested).toEqual([]);

		view.rerender(<Player captions={tracksFor()} defaultCaption="es" />);
		await act(settle);

		expect(requested).toEqual(["https://cdn.example.com/es.vtt?v=1"]);
		expect(view.container.querySelector("[data-slot='video-player-caption']")?.textContent).toBe("Hola");
	});
});
