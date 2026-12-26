// @vitest-environment jsdom

import type { DevulturMedia } from "@devultur/core";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// A stand-in for hls.js: each instance records its `ERROR` handler so a test can report a refused request.
const { players, tokenCalls } = vi.hoisted(() => ({
	players: [] as Array<{ emitError: (data: unknown) => void; destroyed: boolean }>,
	tokenCalls: { count: 0, isRefused: false, isCached: false },
}));
// The player's primitive resolves hls.js from its own `node_modules` (this package doesn't depend on it).
vi.mock("../../primitives/node_modules/hls.js/dist/hls.mjs", () => {
	class FakeHls {
		static Events = { MANIFEST_PARSED: "manifestParsed", LEVEL_SWITCHED: "levelSwitched", ERROR: "hlsError" };
		static isSupported = () => true;
		levels = [];
		currentLevel = -1;
		private readonly record = { emitError: (_data: unknown) => {}, destroyed: false };
		constructor() {
			players.push(this.record);
		}
		private readonly errorHandlers: Array<(event: string, data: unknown) => void> = [];
		on(event: string, handler: (event: string, data: unknown) => void) {
			if (event !== "hlsError") return;
			this.errorHandlers.push(handler);
			this.record.emitError = (data) => {
				for (const errorHandler of this.errorHandlers) errorHandler(event, data);
			};
		}
		off() {}
		loadSource() {}
		attachMedia() {}
		destroy() {
			this.record.destroyed = true;
		}
	}
	return { default: FakeHls };
});

vi.mock("convex/react", () => ({
	useAction: () => async () => {
		tokenCalls.count += 1;
		if (tokenCalls.isRefused) throw new Error("Not allowed any more");
		return { token: `viewer-token-${tokenCalls.isCached ? 1 : tokenCalls.count}`, expiresIn: 3600 };
	},
	useMutation: () => vi.fn(),
	useQuery: () => undefined,
	useConvex: () => ({}),
}));

const { DevulturProvider, Image, Preview } = await import("./react");

const api = { issueViewerToken: "issueViewerToken", createUploadUrl: "createUploadUrl", deleteMedia: "deleteMedia" };
const video: DevulturMedia = { id: "v1", kind: "video", visibility: "private" };

const unauthorized = (code?: string) => ({
	fatal: true,
	details: "manifestLoadError",
	response: { code: 401 },
	networkDetails: { response: code ? JSON.stringify({ code, message: "refused" }) : "" },
});

function renderVideo(media: DevulturMedia) {
	return render(
		<DevulturProvider api={api as never} baseUrl="https://media.example">
			<Preview media={media} fallback={(error) => <span>Fallback: {error.code}</span>} />
		</DevulturProvider>,
	);
}

afterEach(() => {
	cleanup();
	players.length = 0;
	Object.assign(tokenCalls, { count: 0, isRefused: false, isCached: false });
	vi.unstubAllGlobals();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
// The player is rebuilt for each new token: the live one is the last.
const livePlayer = () => players.filter((player) => !player.destroyed).at(-1)!;

async function renderPlayingVideo(media = video) {
	renderVideo(media);
	await waitFor(() => expect(tokenCalls.count).toBe(1));
	await settle();
}

describe("<Preview> video errors", () => {
	it("re-issues once on session_mismatch, then hands session_mismatch to the fallback", async () => {
		await renderPlayingVideo();

		act(() => livePlayer().emitError(unauthorized("session_mismatch")));
		await waitFor(() => expect(tokenCalls.count).toBe(2));
		await settle();
		expect(screen.queryByText(/Fallback/)).toBeNull();

		act(() => livePlayer().emitError(unauthorized("session_mismatch")));
		expect(await screen.findByText("Fallback: session_mismatch")).toBeTruthy();
	});

	it("gets a new token once on another 401, as for one that expired, then hands token_unavailable to the fallback", async () => {
		await renderPlayingVideo();

		act(() => livePlayer().emitError(unauthorized()));
		await waitFor(() => expect(tokenCalls.count).toBe(2));
		await settle();
		expect(screen.queryByText(/Fallback/)).toBeNull();

		act(() => livePlayer().emitError(unauthorized()));
		expect(await screen.findByText("Fallback: token_unavailable")).toBeTruthy();
		expect(tokenCalls.count).toBe(2);
	});

	it.each([
		["token_unavailable", undefined],
		["token_unavailable", "session_mismatch"],
	])("hands %s to the fallback when no new token comes (%s)", async (code, refusal) => {
		await renderPlayingVideo();
		tokenCalls.isRefused = true;

		act(() => livePlayer().emitError(unauthorized(refusal)));
		expect(await screen.findByText(`Fallback: ${code}`)).toBeTruthy();
	});

	it("hands token_unavailable to the fallback when the same token comes back, which would leave the player stopped", async () => {
		tokenCalls.isCached = true;
		await renderPlayingVideo();

		act(() => livePlayer().emitError(unauthorized()));
		expect(await screen.findByText("Fallback: token_unavailable")).toBeTruthy();
		expect(tokenCalls.count).toBe(2);
	});

	it("waits for the new token through every request the player loses with the old one", async () => {
		await renderPlayingVideo();
		const player = livePlayer();

		act(() => {
			player.emitError(unauthorized());
			player.emitError(unauthorized());
		});
		expect(screen.queryByText(/Fallback/)).toBeNull();
		await waitFor(() => expect(livePlayer()).not.toBe(player));
		await settle();
		expect(screen.queryByText(/Fallback/)).toBeNull();
		expect(tokenCalls.count).toBe(2);
	});

	it("stays in a fallback that shows private media, instead of asking for tokens without end", async () => {
		vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }));
		const poster: DevulturMedia = { id: "p1", kind: "image", visibility: "private" };
		render(
			<DevulturProvider api={api as never} baseUrl="https://media.example">
				<Preview media={video} fallback={<Image media={poster} alt="Poster" fallback={<span>No poster</span>} />} />
			</DevulturProvider>,
		);
		await waitFor(() => expect(tokenCalls.count).toBe(1));
		await settle();

		// Every player that comes back is refused, as the poster is.
		for (let round = 0; round < 10; round += 1) {
			act(() => players.at(-1)?.emitError(unauthorized()));
			await act(settle);
		}
		expect(tokenCalls.count).toBe(2);
		expect(screen.getByText("No poster")).toBeTruthy();
	});

	it("asks for no token when a public video is refused", async () => {
		await renderPlayingVideo({ ...video, visibility: "public" });

		act(() => livePlayer().emitError(unauthorized()));
		expect(await screen.findByText(/Fallback/)).toBeTruthy();
		expect(tokenCalls.count).toBe(1);
	});

	it("hands http_error to the fallback when the playlist never got an answer", async () => {
		await renderPlayingVideo();

		act(() => livePlayer().emitError({ fatal: true, details: "manifestLoadError" }));
		expect(await screen.findByText("Fallback: http_error")).toBeTruthy();
	});

	it("hands render_failed to the fallback when the video can't be played", async () => {
		await renderPlayingVideo();

		act(() => livePlayer().emitError({ fatal: true, details: "bufferAppendError" }));
		expect(await screen.findByText("Fallback: render_failed")).toBeTruthy();
	});

	it("keeps playing through errors hls.js recovers from", async () => {
		await renderPlayingVideo();

		act(() => livePlayer().emitError({ fatal: false, details: "fragLoadError", response: { code: 503 } }));
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(screen.queryByText(/Fallback/)).toBeNull();
	});
});
