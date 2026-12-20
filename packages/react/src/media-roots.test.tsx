// @vitest-environment jsdom
import { SESSION_HEADER } from "@devultur/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, expect, it, vi } from "vitest";
import {
	createVideoPlayerController,
	fetchCaptionCues,
	Transcript,
	type TranscriptProps,
	UploadZone,
	type UploadZoneProps,
	VideoPlayer,
} from "./index";
import { Transcript as TranscriptRoot } from "./parts/transcript";
import { UploadZone as UploadRoot } from "./parts/upload-zone";
import { VideoPlayerVideo } from "./parts/video-player";

const track = { locale: "es", label: "Español", src: "/es.vtt?v=1" };
const vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<b>Hola</b>\n\n00:00:03.000 --> 00:00:05.000\nmundo\n";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

it("shares both default components with their parts entries", () => {
	expect(Transcript).toBe(TranscriptRoot);
	expect(UploadZone).toBe(UploadRoot);
	const props: UploadZoneProps = { getUploadUrl: async () => ({ url: "/put" }) };
	render(<UploadZone {...props} />);
	expect(screen.getByRole("button", { name: "Browse files" })).toBeTruthy();
});

it("loads standalone cues, marks the current line and seeks by its start time", async () => {
	const fetch = vi.fn(async () => new Response(vtt));
	vi.stubGlobal("fetch", fetch);
	const cues = await fetchCaptionCues(track);
	expect(fetch).toHaveBeenCalledWith(track.src, { headers: undefined });
	const props: TranscriptProps = { cues, currentTime: 2, onSeek: vi.fn() };
	render(<Transcript {...props} />);
	const active = screen.getByRole("option", { selected: true });
	expect(active.textContent).toBe("0:01 Hola");
	expect(active.querySelector("b")).toBeNull();
	fireEvent.click(screen.getByRole("option", { name: "0:03 mundo" }));
	expect(props.onSeek).toHaveBeenCalledWith(3);
	expect(screen.getByRole("option", { selected: true }).textContent).toBe("0:03 mundo");
	expect(fetch).toHaveBeenCalledTimes(1);
});

it("encodes explicit caption access and reports delivery failures", async () => {
	const fetch = vi.fn(async () => new Response("", { status: 401 }));
	vi.stubGlobal("fetch", fetch);
	const request = fetchCaptionCues({ ...track, src: `${track.src}#cue` }, { token: "a&b", sessionSecret: "session" });
	await expect(request).rejects.toThrow("HTTP 401");
	expect(fetch).toHaveBeenCalledWith("/es.vtt?v=1&token=a%26b", { headers: { [SESSION_HEADER]: "session" } });
});

it("replaces stale tokens without rewriting other caption parameters", async () => {
	const fetch = vi.fn(async () => new Response(vtt));
	vi.stubGlobal("fetch", fetch);
	const src = "../es.vtt?part=a%20b&token=old&%74oken=older&download#cue";
	await fetchCaptionCues({ ...track, src }, { token: "new & fresh" });
	expect(fetch).toHaveBeenCalledWith("../es.vtt?part=a%20b&download&token=new%20%26%20fresh", { headers: undefined });
	await fetchCaptionCues({ ...track, src: "/es.vtt?token=signed" });
	expect(fetch).toHaveBeenLastCalledWith("/es.vtt?token=signed", { headers: undefined });
});

it.each([
	"token",
	"sessionSecret",
] as const)("retries a refused transcript when %s changes and reuses the loaded file", async (field) => {
	vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const fetch = vi.fn(async (url: string, init?: RequestInit) => {
		const access =
			field === "token"
				? new URL(url, location.href).searchParams.get("token")
				: new Headers(init?.headers).get(SESSION_HEADER);
		return access === "valid" ? new Response(vtt) : new Response("", { status: 401 });
	});
	vi.stubGlobal("fetch", fetch);
	const player = createVideoPlayerController();
	const lesson = (access: string) => (
		<>
			<VideoPlayer src="/lesson.mp4" captions={[track]} controller={player} {...{ [field]: access }}>
				<VideoPlayerVideo />
			</VideoPlayer>
			<Transcript player={player} />
		</>
	);
	const view = render(lesson("expired"));
	await act(settle);
	expect(screen.queryAllByRole("option")).toHaveLength(0);
	view.rerender(lesson("expired"));
	await act(settle);
	expect(fetch).toHaveBeenCalledTimes(1);
	view.rerender(lesson("valid"));
	await act(settle);
	expect(screen.queryAllByRole("option")).toHaveLength(2);
	view.rerender(lesson("next"));
	await act(settle);
	expect(screen.queryAllByRole("option")).toHaveLength(2);
	expect(fetch).toHaveBeenCalledTimes(2);
});

it("ignores an expired request that fails after a newer track request succeeds", async () => {
	vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	let refuse = () => {};
	const expired = new Promise<Response>((resolve) => {
		refuse = () => resolve(new Response("", { status: 401 }));
	});
	const fetch = vi.fn(async (url: string) => (url.includes("expired") ? expired : new Response(vtt)));
	vi.stubGlobal("fetch", fetch);
	const player = createVideoPlayerController();
	const lesson = (token: string) => (
		<>
			<VideoPlayer src="/lesson.mp4" captions={[track]} defaultCaption="es" token={token} controller={player}>
				<VideoPlayerVideo />
			</VideoPlayer>
			<Transcript player={player} />
		</>
	);
	const view = render(lesson("expired"));
	await act(settle);
	view.rerender(lesson("valid"));
	await act(settle);
	expect(screen.queryAllByRole("option")).toHaveLength(2);
	await act(refuse);
	await act(settle);
	expect(player.getState()?.caption).toBe("es");
	expect(await player.cuesFor("es")).toHaveLength(2);
	expect(fetch).toHaveBeenCalledTimes(2);
});

it("retries a refused file on a replacement player that reuses the controller and track", async () => {
	vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const fetch = vi
		.fn()
		.mockResolvedValueOnce(new Response("", { status: 401 }))
		.mockResolvedValueOnce(new Response(vtt));
	vi.stubGlobal("fetch", fetch);
	const player = createVideoPlayerController();
	const lesson = (key: string) => (
		<>
			<VideoPlayer key={key} src="/lesson.mp4" captions={[track]} token={key} controller={player}>
				<VideoPlayerVideo />
			</VideoPlayer>
			<Transcript player={player} />
		</>
	);
	const view = render(lesson("expired"));
	await act(settle);
	view.rerender(lesson("valid"));
	await act(settle);
	expect(screen.queryAllByRole("option")).toHaveLength(2);
	expect(fetch).toHaveBeenCalledTimes(2);
});

it.each([200, 401])("discards selectable lines when a replacement track returns no cues (%i)", async (status) => {
	vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.stubGlobal("fetch", async (url: string) =>
		url.includes("next") ? new Response("", { status }) : new Response(vtt),
	);
	const player = createVideoPlayerController();
	const lesson = (name: string) => (
		<>
			<VideoPlayer
				src={`/${name}.mp4`}
				captions={[{ ...track, src: `/${name}.vtt` }]}
				defaultCaption="es"
				controller={player}
			>
				<VideoPlayerVideo />
			</VideoPlayer>
			<Transcript player={player} />
		</>
	);
	const view = render(lesson("first"));
	await act(settle);
	expect(screen.getAllByRole("option")).toHaveLength(2);
	view.rerender(lesson("next"));
	await act(settle);
	expect(player.getState()?.cues).toEqual([]);
	expect(screen.queryAllByRole("option")).toEqual([]);
	expect(screen.getByRole("listbox").hasAttribute("aria-busy")).toBe(false);
});
