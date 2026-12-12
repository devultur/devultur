// @vitest-environment jsdom
// The transcript parts: next to a player through its controller, and on their own with lines and time from the app.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Transcript, TranscriptCue } from "./transcript";
import { createVideoPlayerController, VideoPlayer, type VideoPlayerController, VideoPlayerVideo } from "./video-player";

const SRC = "https://cdn.example.com/clip.mp4";
const CAPTIONS = [
	{ locale: "es", label: "Español", src: "https://cdn.example.com/es.vtt" },
	{ locale: "en", label: "English", src: "https://cdn.example.com/en.vtt" },
];
const VTT: Record<string, string> = {
	es: "WEBVTT\n\n00:00:00.000 --> 00:00:04.000\nHola\n\n00:00:04.000 --> 00:01:10.000\n<b>mundo</b>\n",
	en: "WEBVTT\n\n00:00:00.000 --> 00:00:04.000\nHello\n\n00:00:04.000 --> 00:01:10.000\nworld\n",
};
const LINES = [
	{ start: 0, end: 4, text: "Uno" },
	{ start: 4, end: 9, text: "Dos" },
];

let requested: string[] = [];

beforeEach(() => {
	requested = [];
	HTMLMediaElement.prototype.load = () => {};
	vi.stubGlobal("fetch", async (url: string) => {
		requested.push(url);
		return new Response(url.includes("/es.vtt") ? VTT.es : VTT.en, { status: 200 });
	});
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

const lineTexts = () => screen.getAllByRole("button").map((line) => line.textContent);
const activeLine = () => document.querySelector("[data-slot='transcript-cue'][data-active]")?.textContent;
const videoOf = (view: ReturnType<typeof render>) => view.container.querySelector("video") as HTMLVideoElement;

describe("Transcript next to a player", () => {
	type PageProps = { player: VideoPlayerController; isTranscriptFirst?: boolean; locale?: string };

	function Page({ player, isTranscriptFirst = false, locale }: PageProps) {
		const lines = <Transcript player={player} locale={locale} />;
		return (
			<>
				{isTranscriptFirst && lines}
				<VideoPlayer src={SRC} captions={CAPTIONS} defaultCaption="es" controller={player}>
					<VideoPlayerVideo />
				</VideoPlayer>
				{!isTranscriptFirst && lines}
			</>
		);
	}

	it("lists the captions the player shows, each with its start, from the file the player loaded", async () => {
		render(<Page player={createVideoPlayerController()} />);
		await act(settle);

		expect(lineTexts()).toEqual(["0:00Hola", "0:04mundo"]);
		expect(screen.getByRole("group", { name: "Transcript" })).toBeTruthy();
		expect(requested).toEqual(["https://cdn.example.com/es.vtt"]);
	});

	it("marks the line playing as the video plays, and seeks the video to a line chosen", async () => {
		const view = render(<Page player={createVideoPlayerController()} />);
		await act(settle);
		const video = videoOf(view);

		act(() => {
			video.currentTime = 6;
			video.dispatchEvent(new Event("timeupdate"));
		});
		expect(activeLine()).toBe("0:04mundo");

		fireEvent.click(screen.getByRole("button", { name: "0:00Hola" }));
		expect(video.currentTime).toBe(0);
		expect(activeLine()).toBe("0:00Hola");
	});

	it("follows a player that comes after it in the page", async () => {
		render(<Page player={createVideoPlayerController()} isTranscriptFirst />);
		await act(settle);

		expect(lineTexts()).toEqual(["0:00Hola", "0:04mundo"]);
	});

	it("switches to another locale's lines when `locale` changes", async () => {
		const player = createVideoPlayerController();
		const view = render(<Page player={player} />);
		await act(settle);
		view.rerender(<Page player={player} locale="en" />);
		await act(settle);

		expect(lineTexts()).toEqual(["0:00Hello", "0:04world"]);
	});
});

describe("Transcript on its own", () => {
	it("marks the line at the time it's given, and follows new times and lines", async () => {
		const view = render(<Transcript cues={LINES} currentTime={1} />);
		await act(settle);
		expect(activeLine()).toBe("0:00Uno");

		view.rerender(<Transcript cues={LINES} currentTime={5} />);
		expect(activeLine()).toBe("0:04Dos");

		view.rerender(<Transcript cues={[{ start: 0, end: 9, text: "Tres" }]} currentTime={5} />);
		expect(lineTexts()).toEqual(["0:00Tres"]);
		expect(activeLine()).toBe("0:00Tres");

		view.rerender(<Transcript cues={LINES} currentTime={5} labels={{ transcript: "Líneas" }} />);
		expect(screen.getByRole("group", { name: "Líneas" })).toBeTruthy();
	});

	it("calls `onSeek` with a line's start when it's chosen", async () => {
		const onSeek = vi.fn();
		render(<Transcript cues={LINES} onSeek={onSeek} />);
		await act(settle);

		fireEvent.click(screen.getByRole("button", { name: "0:04Dos" }));
		expect(onSeek).toHaveBeenCalledWith(4);
	});

	it("renders what `children` gives, for the list and for each line", async () => {
		const view = render(
			<Transcript cues={LINES} currentTime={5} labels={{ transcript: "Transcripción" }} className="lines">
				{({ cues }) =>
					cues.map((cue, index) => (
						<TranscriptCue key={cue.start} value={index} className="line">
							{({ text, isActive }) => (isActive ? `▶ ${text}` : text)}
						</TranscriptCue>
					))
				}
			</Transcript>,
		);
		await act(settle);

		expect(view.container.querySelector(".lines")?.getAttribute("aria-label")).toBe("Transcripción");
		expect(lineTexts()).toEqual(["Uno", "▶ Dos"]);
		expect(view.container.querySelectorAll("button.line")).toHaveLength(2);
	});
});
