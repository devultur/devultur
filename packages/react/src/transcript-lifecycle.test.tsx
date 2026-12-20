// @vitest-environment jsdom

import { useState } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createVideoPlayerController, Transcript, VideoPlayer, type VideoPlayerController } from "./index";
import { VideoPlayerVideo } from "./parts/video-player";

const track = { src: "/es.vtt", locale: "es", label: "ES" };
const vtt = (text: string) => `WEBVTT\n\n00:00:00.000 --> 00:00:05.000\n${text}\n`;
const numberedLines = (count: number) =>
	"WEBVTT\n\n" +
	Array.from({ length: count }, (_, index) => `00:00:0${index}.000 --> 00:00:0${index + 1}.000\nLine ${index}`).join(
		"\n\n",
	);
function lesson(player: VideoPlayerController, token: string, captions = [track]) {
	return (
		<VideoPlayer src="/lesson.mp4" controller={player} token={token} captions={captions}>
			<VideoPlayerVideo />
		</VideoPlayer>
	);
}

function heldFile() {
	let answer = (_response: Response) => {};
	const pending = new Promise<Response>((resolve) => {
		answer = resolve;
	});
	const fetch = vi.fn(async (url: string) => (url.includes("token=old") ? pending : new Response(vtt("Current"))));
	vi.stubGlobal("fetch", fetch);
	return { fetch, answer };
}

beforeEach(() => {
	vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

it("ignores a retired player's late 401 after retrying a controlled track on a new origin", async () => {
	const player = createVideoPlayerController();
	const changes = vi.fn();
	let refuse = () => {};
	const pending = new Promise<Response>((resolve) => {
		refuse = () => resolve(new Response("", { status: 401 }));
	});
	const fetch = vi
		.fn()
		.mockReturnValueOnce(pending)
		.mockReturnValueOnce(pending)
		.mockResolvedValueOnce(new Response(vtt("Current")));
	vi.stubGlobal("fetch", fetch);
	function Page({ src, replaced = false }: { src: string; replaced?: boolean }) {
		const [caption, setCaption] = useState<string | null>("es");
		return (
			<>
				<VideoPlayer
					key={replaced ? "new" : "old"}
					src={src}
					token="viewer"
					captions={[track]}
					controller={player}
					caption={caption}
					onCaptionChange={(locale) => {
						changes(locale);
						setCaption(locale);
					}}
				>
					<VideoPlayerVideo />
				</VideoPlayer>
				<Transcript player={player} />
			</>
		);
	}
	const view = render(<Page src="/first.mp4" />);
	await act(settle);
	view.rerender(<Page src="https://external.example/other.mp4" />);
	await act(settle);
	view.rerender(<Page src="/next.mp4" replaced />);
	await act(settle);
	expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/es.vtt?token=viewer", "/es.vtt", "/es.vtt?token=viewer"]);
	expect(player.getState()?.cues[0]?.text).toBe("Current");
	await act(refuse);
	await act(settle);
	expect(changes).not.toHaveBeenCalled();
	expect(player.getState()?.caption).toBe("es");
	expect(player.getState()?.cues[0]?.text).toBe("Current");
	expect(screen.getByRole("option").textContent).toBe("0:00 Current");
});

it.each([200, 401])("forgets an absent track's old pending request on renewal (late %i)", async (status) => {
	const { fetch, answer } = heldFile();
	const player = createVideoPlayerController();
	const page = (token: string, offered: boolean) => (
		<>
			{lesson(player, token, offered ? [track] : [])}
			<Transcript player={player} />
		</>
	);
	const view = render(page("old", true));
	await act(settle);
	view.rerender(page("fresh", false));
	await act(settle);
	view.rerender(page("fresh", true));
	await act(settle);
	await act(() => answer(new Response(vtt("Old"), { status })));
	await act(settle);
	expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/es.vtt?token=old", "/es.vtt?token=fresh"]);
	expect(screen.getByRole("option").textContent).toBe("0:00 Current");
	expect((await player.cuesFor("es"))?.[0]?.text).toBe("Current");
	expect(fetch).toHaveBeenCalledTimes(2);
});

it("ends a detached transcript's pending state and ignores the late file", async () => {
	const { answer } = heldFile();
	const player = createVideoPlayerController();
	const page = (attached: boolean) => (
		<>
			{attached && lesson(player, "old")}
			<Transcript player={player} />
		</>
	);
	const view = render(page(true));
	await act(settle);
	const panel = screen.getByRole("listbox");
	expect(panel.getAttribute("aria-busy")).toBe("true");
	view.rerender(page(false));
	await act(settle);
	expect(panel.hasAttribute("data-loading")).toBe(false);
	await act(() => answer(new Response(vtt("Old"))));
	await act(settle);
	expect(panel.hasAttribute("aria-busy")).toBe(false);
	expect(screen.queryAllByRole("option")).toHaveLength(0);
});

it("retries a pending track when the video stops sharing its origin", async () => {
	const { fetch, answer } = heldFile();
	const player = createVideoPlayerController();
	const page = (src: string) => (
		<>
			<VideoPlayer src={src} token="old" captions={[track]} controller={player}>
				<VideoPlayerVideo />
			</VideoPlayer>
			<Transcript player={player} />
		</>
	);
	const view = render(page("/lesson.mp4"));
	await act(settle);
	view.rerender(page("https://external.example/lesson.mp4"));
	await act(settle);
	await act(() => answer(new Response(vtt("Old"))));
	await act(settle);
	expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/es.vtt?token=old", "/es.vtt"]);
	expect(screen.getByRole("option").textContent).toBe("0:00 Current");
});

it("keeps keyboard focus and the loaded cues when just the label changes", async () => {
	const { fetch } = heldFile();
	const player = createVideoPlayerController();
	const page = (label: string) => (
		<>
			{lesson(player, "fresh", [{ ...track, label }])}
			<Transcript player={player} />
		</>
	);
	const view = render(page("ES"));
	await act(settle);
	const option = screen.getByRole("option");
	act(() => option.focus());
	view.rerender(page("Español"));
	await act(settle);
	expect(player.getState()?.captions[0]?.label).toBe("Español");
	expect(document.activeElement).toBe(option);
	expect(fetch).toHaveBeenCalledTimes(1);
});

it("recovers the last remaining option when a shorter file resolves immediately", async () => {
	const player = createVideoPlayerController();
	const twoLines = `${vtt("First")}\n00:00:05.000 --> 00:00:06.000\nSecond\n`;
	vi.stubGlobal(
		"fetch",
		vi
			.fn()
			.mockResolvedValueOnce(new Response(twoLines))
			.mockResolvedValueOnce(new Response(vtt("Replacement"))),
	);
	const page = (src: string) => (
		<>
			{lesson(player, "fresh", [{ ...track, src }])}
			<Transcript player={player} />
		</>
	);
	const view = render(page("/first.vtt"));
	await act(settle);
	act(() => screen.getByRole("option", { name: "0:05 Second" }).focus());
	view.rerender(page("/next.vtt"));
	await act(settle);
	expect(document.activeElement).toBe(screen.getByRole("option", { name: "0:00 Replacement" }));
});

it.each([
	{ count: 1, index: 0, leave: false },
	{ count: 3, index: 1, leave: false },
	{ count: 1, index: 0, leave: true },
])("restores focus after replacing a track with $count lines unless the viewer leaves ($leave)", async ({
	count,
	index,
	leave,
}) => {
	const player = createVideoPlayerController();
	let answer = () => {};
	const pending = new Promise<Response>((resolve) => {
		answer = () => resolve(new Response(numberedLines(count)));
	});
	vi.stubGlobal(
		"fetch",
		vi
			.fn()
			.mockResolvedValueOnce(new Response(numberedLines(2)))
			.mockReturnValueOnce(pending),
	);
	const page = (src: string) => (
		<>
			{lesson(player, "fresh", [{ ...track, src }])}
			<Transcript player={player} />
			<button type="button">Next</button>
		</>
	);
	const view = render(page("/first.vtt"));
	await act(settle);
	act(() => screen.getAllByRole("option")[1]!.focus());
	view.rerender(page("/second.vtt"));
	await act(settle);
	expect(screen.queryAllByRole("option")).toHaveLength(0);
	expect(document.activeElement).toBe(screen.getByRole("listbox"));
	const next = screen.getByRole("button", { name: "Next" });
	if (leave) act(() => next.focus());
	await act(answer);
	await act(settle);
	const options = screen.getAllByRole("option");
	expect(document.activeElement).toBe(leave ? next : options[index]);
	if (!leave) expect(options[index]?.tabIndex).toBe(0);
});

it.each([true, false])("keeps the focused index through a superseded request (controlled %s)", async (controlled) => {
	const player = createVideoPlayerController();
	let finishOld = () => {};
	const pending = new Promise<Response>((resolve) => {
		finishOld = () => resolve(new Response(vtt("Obsolete")));
	});
	vi.stubGlobal("fetch", async (url: string) => {
		if (url === "/pending.vtt") return pending;
		return new Response(numberedLines(url === "/en.vtt" ? 3 : 5));
	});
	const page = (src: string, locale = "es") => (
		<>
			<VideoPlayer
				src="/lesson.mp4"
				controller={player}
				captions={[{ ...track, src, locale }]}
				caption={controlled ? locale : undefined}
				defaultCaption="es"
			>
				<VideoPlayerVideo />
			</VideoPlayer>
			<Transcript player={player} />
		</>
	);
	const view = render(page("/first.vtt"));
	await act(settle);
	act(() => screen.getAllByRole("option")[4]!.focus());
	view.rerender(page("/pending.vtt"));
	await act(settle);
	expect(screen.queryAllByRole("option")).toHaveLength(0);
	view.rerender(page("/en.vtt", "en"));
	await act(settle);
	await act(finishOld);
	await act(settle);
	const options = screen.getAllByRole("option");
	expect(options).toHaveLength(3);
	expect(document.activeElement).toBe(options[2]);
	expect(options.map((line) => line.tabIndex)).toEqual([-1, -1, 0]);
});
