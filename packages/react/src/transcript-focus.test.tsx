// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createVideoPlayerController, Transcript, VideoPlayer } from "./index";
import { VideoPlayerVideo } from "./parts/video-player";

const spanish = { locale: "es", label: "ES", src: "/es.vtt" };
const english = { locale: "en", label: "EN", src: "/en.vtt" };
function track(count: number, label = "Line") {
	const lines = Array.from(
		{ length: count },
		(_, index) => `00:00:0${index}.000 --> 00:00:0${index + 1}.000\n${label} ${index + 1}`,
	);
	return new Response(`WEBVTT\n\n${lines.join("\n\n")}`);
}

beforeEach(() => {
	vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

it.each([false, true])("restores focus after reconnecting unless the viewer has left (%s)", async (leave) => {
	const player = createVideoPlayerController();
	let release = () => {};
	const waiting = new Promise<Response>((resolve) => {
		release = () => resolve(track(1));
	});
	vi.stubGlobal("fetch", async (url: string) =>
		url === "/pending.vtt" ? waiting : track(url === english.src ? 3 : 5),
	);
	const page = (src?: string) => (
		<>
			{src && (
				<VideoPlayer src="/lesson.mp4" controller={player} captions={[{ ...spanish, src }]}>
					<VideoPlayerVideo />
				</VideoPlayer>
			)}
			<Transcript player={player} />
			<button type="button">Next</button>
		</>
	);
	const view = render(page(spanish.src));
	await act(settle);
	act(() => screen.getAllByRole("option")[4]!.focus());
	view.rerender(page("/pending.vtt"));
	await act(settle);
	view.rerender(page());
	await act(settle);
	expect(document.activeElement).toBe(screen.getByRole("listbox"));
	const next = screen.getByRole("button", { name: "Next" });
	if (leave) act(() => next.focus());
	view.rerender(page(english.src));
	await act(settle);
	await act(release);
	await act(settle);
	const lines = screen.getAllByRole("option");
	expect(lines).toHaveLength(3);
	if (leave) {
		expect(document.activeElement).toBe(next);
		return;
	}
	expect(document.activeElement).toBe(lines[2]);
	expect(lines.map((line) => line.tabIndex)).toEqual([-1, -1, 0]);
	fireEvent.keyDown(lines[2]!, { key: "ArrowUp" });
	await act(settle);
	expect(document.activeElement).toBe(lines[1]);
});

it.each([false, true])("retains focus on a preloaded track with reused buttons (same text %s)", async (sameText) => {
	const player = createVideoPlayerController();
	const fetch = vi.fn(async (url: string) =>
		track(5, !sameText && url === english.src ? "A taller translated line" : "Line"),
	);
	vi.stubGlobal("fetch", fetch);
	render(
		<>
			<VideoPlayer controller={player} src="/lesson.mp4" captions={[spanish, english]} defaultCaption="es">
				<VideoPlayerVideo />
			</VideoPlayer>
			<Transcript player={player} />
		</>,
	);
	await act(settle);
	await player.cuesFor("en");
	const panel = screen.getByRole("listbox");
	const line = screen.getAllByRole("option")[4]!;
	act(() => line.focus());
	vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 260, 160));
	vi.spyOn(line, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 320, 260, 80));
	const scrollTo = vi.fn();
	Object.defineProperty(panel, "scrollTo", { value: scrollTo });
	act(() => player.setCaption("en"));
	await act(settle);
	expect(document.activeElement).toBe(line);
	if (!sameText) expect(scrollTo).toHaveBeenCalledWith({ top: 280, behavior: "auto" });
	expect(fetch).toHaveBeenCalledTimes(2);
});
