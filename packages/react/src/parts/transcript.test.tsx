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

const lineTexts = () => screen.getAllByRole("option").map((line) => line.textContent);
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

		expect(lineTexts()).toEqual(["0:00 Hola", "0:04 mundo"]);
		expect(screen.getByRole("listbox", { name: "Transcript" })).toBeTruthy();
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
		expect(activeLine()).toBe("0:04 mundo");

		fireEvent.click(screen.getByRole("option", { name: "0:00 Hola" }));
		expect(video.currentTime).toBe(0);
		expect(activeLine()).toBe("0:00 Hola");
	});

	it("follows a player that comes after it in the page", async () => {
		render(<Page player={createVideoPlayerController()} isTranscriptFirst />);
		await act(settle);

		expect(lineTexts()).toEqual(["0:00 Hola", "0:04 mundo"]);
	});

	it("switches to another locale's lines when `locale` changes", async () => {
		const player = createVideoPlayerController();
		const view = render(<Page player={player} />);
		await act(settle);
		view.rerender(<Page player={player} locale="en" />);
		await act(settle);

		expect(lineTexts()).toEqual(["0:00 Hello", "0:04 world"]);
	});

	it("shows no lines and stops loading when `locale` names captions the player doesn't have", async () => {
		const answerEnglish = holdEnglish();
		const player = createVideoPlayerController();
		const view = render(<Page player={player} />);
		await act(settle);
		view.rerender(<Page player={player} locale="en" />);
		expect(screen.getByRole("listbox", { name: "Transcript" }).getAttribute("aria-busy")).toBe("true");
		expect(screen.queryAllByRole("option")).toEqual([]);
		expect(activeLine()).toBeUndefined();

		view.rerender(<Page player={player} locale="fr" />);
		await act(answerEnglish);
		await act(settle);
		expect(screen.queryAllByRole("option")).toEqual([]);
		expect(screen.getByRole("listbox", { name: "Transcript" }).hasAttribute("aria-busy")).toBe(false);
	});

	it("ignores a file that arrives after `locale` moved on", async () => {
		const answerEnglish = holdEnglish();
		const player = createVideoPlayerController();
		const view = render(<Page player={player} locale="en" />);
		await act(settle);
		view.rerender(<Page player={player} locale="es" />);
		await act(settle);
		await act(answerEnglish);
		await act(settle);

		expect(lineTexts()).toEqual(["0:00 Hola", "0:04 mundo"]);
	});

	it("drops a player's lines when it's given another player that isn't on the page", async () => {
		const shown = createVideoPlayerController();
		const Swap = ({ followed }: { followed: VideoPlayerController }) => (
			<>
				<VideoPlayer src={SRC} captions={CAPTIONS} defaultCaption="es" controller={shown}>
					<VideoPlayerVideo />
				</VideoPlayer>
				<Transcript player={followed} />
			</>
		);
		const view = render(<Swap followed={shown} />);
		await act(settle);
		expect(lineTexts()).toHaveLength(2);

		view.rerender(<Swap followed={createVideoPlayerController()} />);
		await act(settle);
		expect(screen.queryAllByRole("option")).toEqual([]);
	});
});

describe("Transcript as the player's captions change", () => {
	it("shows the new file's lines when a track's URL changes", async () => {
		vi.stubGlobal("fetch", async (url: string) => {
			const text = url.includes("v=2") ? "Nuevo" : "Viejo";
			return new Response(`WEBVTT\n\n00:00:00.000 --> 00:00:04.000\n${text}\n`, { status: 200 });
		});
		const player = createVideoPlayerController();
		const Lesson = ({ version }: { version: number }) => (
			<>
				<VideoPlayer
					src={SRC}
					captions={[{ locale: "es", label: "Español", src: `https://cdn.example.com/es.vtt?v=${version}` }]}
					defaultCaption="es"
					controller={player}
				>
					<VideoPlayerVideo />
				</VideoPlayer>
				<Transcript player={player} />
			</>
		);
		const view = render(<Lesson version={1} />);
		await act(settle);
		expect(lineTexts()).toEqual(["0:00 Viejo"]);

		view.rerender(<Lesson version={2} />);
		await act(settle);
		expect(lineTexts()).toEqual(["0:00 Nuevo"]);
	});

	it("starts from a new player's own captions, not the ones the last player showed", async () => {
		const first = createVideoPlayerController();
		const second = createVideoPlayerController();
		const Two = ({ followed }: { followed: VideoPlayerController }) => (
			<>
				<VideoPlayer src={SRC} captions={CAPTIONS} defaultCaption="en" controller={first}>
					<VideoPlayerVideo />
				</VideoPlayer>
				<VideoPlayer src={SRC} captions={CAPTIONS} controller={second}>
					<VideoPlayerVideo />
				</VideoPlayer>
				<Transcript player={followed} />
			</>
		);
		const view = render(<Two followed={first} />);
		await act(settle);
		expect(lineTexts()).toEqual(["0:00 Hello", "0:04 world"]);

		view.rerender(<Two followed={second} />);
		await act(settle);
		expect(lineTexts()).toEqual(["0:00 Hola", "0:04 mundo"]);
	});
});

// The English file waits until the test answers it; the Spanish one comes at once.
function holdEnglish() {
	let answer = () => {};
	vi.stubGlobal("fetch", (url: string) => {
		requested.push(url);
		if (!url.includes("/en.vtt")) return Promise.resolve(new Response(VTT.es, { status: 200 }));
		return new Promise<Response>((resolve) => {
			answer = () => resolve(new Response(VTT.en, { status: 200 }));
		});
	});
	return () => answer();
}

describe("Transcript on its own", () => {
	it("marks the line at the time it's given, and follows new times and lines", async () => {
		const view = render(<Transcript cues={LINES} currentTime={1} />);
		await act(settle);
		expect(activeLine()).toBe("0:00 Uno");

		view.rerender(<Transcript cues={LINES} currentTime={5} />);
		expect(activeLine()).toBe("0:04 Dos");

		view.rerender(<Transcript cues={[{ start: 0, end: 9, text: "Tres" }]} currentTime={5} />);
		expect(lineTexts()).toEqual(["0:00 Tres"]);
		expect(activeLine()).toBe("0:00 Tres");

		view.rerender(<Transcript cues={LINES} currentTime={5} labels={{ transcript: "Líneas" }} />);
		expect(screen.getByRole("listbox", { name: "Líneas" })).toBeTruthy();
	});

	it("keeps a chosen line through a render with the same lines and time", async () => {
		const view = render(<Transcript cues={[...LINES]} currentTime={1} />);
		await act(settle);
		fireEvent.click(screen.getByRole("option", { name: "0:04 Dos" }));
		view.rerender(<Transcript cues={[...LINES]} currentTime={1} />);

		expect(activeLine()).toBe("0:04 Dos");
	});

	it("hands focus to the last line left when shorter lines replace the focused one", async () => {
		const three = [...LINES, { start: 9, end: 12, text: "Tres" }];
		const view = render(<Transcript cues={three} />);
		await act(settle);
		act(() => screen.getByRole("option", { name: "0:09 Tres" }).focus());

		view.rerender(<Transcript cues={LINES} />);
		await act(settle);
		expect(document.activeElement).toBe(screen.getByRole("option", { name: "0:04 Dos" }));
	});

	it("calls `onSeek` with a line's start when it's chosen", async () => {
		const onSeek = vi.fn();
		render(<Transcript cues={LINES} onSeek={onSeek} />);
		await act(settle);

		fireEvent.click(screen.getByRole("option", { name: "0:04 Dos" }));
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
