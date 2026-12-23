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
