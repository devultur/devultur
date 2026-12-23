// @vitest-environment jsdom

import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { MediaRouterLike } from "./types";
import { useVideoProcessing } from "./use-video-processing";

afterEach(cleanup);

const client: MediaRouterLike = {
	transcode: async () => ({ jobId: "job1" }),
	getTranscodeStatus: async () => ({ status: "completed" }),
	requestCaptions: async () => ({ transcriptId: "transcript1" }),
	getCaptionsStatus: async () => ({ status: "completed" }),
	getMediaUrl: (key) => `https://media.example/v1/media/${key}`,
};
const LOCALES = ["es-CO"];

it("asks the latest client the app passed", async () => {
	const clientThatSees = (status: string): MediaRouterLike => ({
		...client,
		getTranscodeStatus: async () => ({ status }),
	});
	const { result, rerender } = renderHook(
		({ media }) => useVideoProcessing(media, "private/video/abc/raw/clip.mp4", { pollInterval: 5 }),
		{ initialProps: { media: clientThatSees("running") } },
	);
	await waitFor(() => expect(result.current.status).toBe("transcoding"));
	rerender({ media: clientThatSees("completed") });
	await waitFor(() => expect(result.current.status).toBe("ready"));
});

it("follows the video to the end when the app passes a new client on every render", async () => {
	let polls = 0;
	const { result } = renderHook(() => {
		const token = `token-${polls}`;
		const media: MediaRouterLike = {
			...client,
			getTranscodeStatus: async () => ({ status: ++polls < 3 ? "running" : "completed" }),
			getMediaUrl: (key) => `https://media.example/v1/media/${key}?token=${token}`,
		};
		return useVideoProcessing(media, "private/video/abc/raw/clip.mp4", { locales: LOCALES, pollInterval: 5 });
	});
	await waitFor(() => expect(result.current.status).toBe("ready"));
	expect(polls).toBe(3);
	expect(result.current.vttUrls["es-CO"]).toBe(
		"https://media.example/v1/media/private/video/abc/captions/es-CO.vtt?token=token-3",
	);
});

it.each([
	["private/video/abc/raw/clip.mp4", "private/video/abc"],
	["public/video/abc/raw/clip.mp4", "public/video/abc"],
	["video/abc/raw/clip.mp4", "video/abc"],
])("gives the addresses of what %s became", async (videoKey, folder) => {
	const { result } = renderHook(() => useVideoProcessing(client, videoKey, { locales: LOCALES, pollInterval: 5 }));
	await waitFor(() => expect(result.current.status).toBe("ready"));
	const base = `https://media.example/v1/media/${folder}`;
	expect(result.current).toMatchObject({
		playlistUrl: `${base}/hls/playlist.m3u8`,
		thumbnailUrl: `${base}/thumbnails/thumbnail.jpg`,
		vttUrls: { "es-CO": `${base}/captions/es-CO.vtt` },
		transcriptId: "transcript1",
	});
});
