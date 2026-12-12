// @vitest-environment jsdom

import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useStoryboard } from "./use-storyboard";

const STORYBOARD = "https://cdn.example.com/v1/media/private/video/v1/storyboard.vtt";
const STORYBOARD_VTT = [
	"WEBVTT",
	"",
	"00:00:00.000 --> 00:00:10.000",
	"sprite-0.jpg#xywh=0,0,160,90",
	"",
	"00:00:10.000 --> 00:00:20.000",
	"https://sprites.elsewhere.example/sprite-1.jpg#xywh=0,0,160,90",
	"",
].join("\n");

type Request = { url: string; headers?: HeadersInit };

// jsdom has no blob URLs.
const jsdomUrl = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL };

afterEach(() => {
	Object.assign(URL, jsdomUrl);
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

// Like the browser's fetch: an abort before the answer rejects it. The storyboard answers when the test says so.
function stubFetch() {
	const requests: Request[] = [];
	let answerStoryboard = () => {};
	vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
		requests.push({ url, headers: init?.headers });
		return new Promise<Response>((resolve, reject) => {
			init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
			if (!url.includes(".vtt")) return resolve(new Response(new Blob(["sprite"]), { status: 200 }));
			answerStoryboard = () => resolve(new Response(STORYBOARD_VTT, { status: 200 }));
		});
	});
	return { requests, answerStoryboard: () => answerStoryboard() };
}

describe("useStoryboard", () => {
	it("loads the frames, with the token in the storyboard's URL and the session secret only on its own origin", async () => {
		const { requests, answerStoryboard } = stubFetch();
		Object.assign(URL, { createObjectURL: () => "blob:sprite-0", revokeObjectURL: vi.fn() });
		const { result } = renderHook(() =>
			useStoryboard({ src: STORYBOARD, token: "viewer-token", sessionSecret: "secret" }),
		);
		answerStoryboard();

		await waitFor(() => expect(result.current).toHaveLength(2));
		expect(result.current.map((cue) => cue.url)).toEqual([
			"blob:sprite-0",
			"https://sprites.elsewhere.example/sprite-1.jpg",
		]);
		expect(requests).toEqual([
			{ url: `${STORYBOARD}?token=viewer-token`, headers: { "X-Devultur-Session": "secret" } },
			{
				url: "https://cdn.example.com/v1/media/private/video/v1/sprite-0.jpg",
				headers: { "X-Devultur-Session": "secret" },
			},
		]);
	});

	it("sends no credentials to a storyboard off the video's origin", async () => {
		const { requests, answerStoryboard } = stubFetch();
		renderHook(() =>
			useStoryboard({
				src: STORYBOARD,
				token: "viewer-token",
				sessionSecret: "secret",
				videoSrc: "https://media.elsewhere.example/v1/media/private/video/v1/clip.mp4",
			}),
		);
		answerStoryboard();
		await settle();

		expect(requests[0]).toEqual({ url: STORYBOARD, headers: undefined });
	});

	it("loads once when only the video's URL changes on the same origin", async () => {
		const { requests, answerStoryboard } = stubFetch();
		const { rerender } = renderHook((videoSrc: string) => useStoryboard({ src: STORYBOARD, videoSrc }), {
			initialProps: "https://cdn.example.com/v1/media/private/video/v1/clip.mp4?token=first",
		});
		answerStoryboard();
		await settle();
		rerender("https://cdn.example.com/v1/media/private/video/v1/clip.mp4?token=refreshed");
		await settle();

		expect(requests.map((request) => request.url)).toEqual([STORYBOARD]);
	});

	it("stops loading when it unmounts: no sprite is requested after", async () => {
		const { requests, answerStoryboard } = stubFetch();
		const { unmount } = renderHook(() => useStoryboard({ src: STORYBOARD, sessionSecret: "secret" }));

		unmount();
		answerStoryboard();
		await settle();

		expect(requests.map((request) => request.url)).toEqual([STORYBOARD]);
	});
});
