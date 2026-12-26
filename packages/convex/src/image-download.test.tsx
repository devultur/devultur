// @vitest-environment jsdom

import React from "react";
import type { DevulturMedia } from "@devultur/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { actions } = vi.hoisted(() => ({ actions: new Map<string, (args: unknown) => Promise<unknown>>() }));
vi.mock("convex/react", () => ({
	useAction: (reference: string) => (args: unknown) => actions.get(reference)?.(args) ?? Promise.resolve(null),
	useMutation: () => vi.fn(),
	useQuery: () => undefined,
	useConvex: () => ({}),
}));

const { DevulturProvider, DevulturViewerProvider, DownloadLink, Image, useDevultur } = await import("./react");

const BASE_URL = "https://media.example";
const api = { issueViewerToken: "issueViewerToken", createUploadUrl: "createUploadUrl", deleteMedia: "deleteMedia" };
const privateImage: DevulturMedia = { id: "img1", kind: "image", visibility: "private", filename: "id.png" };
const privateFile: DevulturMedia = { id: "doc1", kind: "file", visibility: "private", filename: "id.pdf" };

function renderWithDevultur(element: React.ReactElement) {
	return render(
		<DevulturProvider api={api as never} baseUrl={BASE_URL}>
			{element}
		</DevulturProvider>,
	);
}

const mismatchResponse = () => new Response(JSON.stringify({ code: "session_mismatch" }), { status: 401 });
/** What the delivery answers to a token past its expiry: no code tells it from any other bad one. */
const expiredResponse = () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
const sessionHeaderOf = (init?: RequestInit) => new Headers(init?.headers).get("X-Devultur-Session");

let fetchMock: ReturnType<typeof vi.fn<(url: string, init?: RequestInit) => Promise<Response>>>;
let issueViewerToken: ReturnType<typeof vi.fn<(args: unknown) => Promise<unknown>>>;

beforeEach(() => {
	fetchMock = vi.fn(async () => new Response("bytes"));
	vi.stubGlobal("fetch", fetchMock);
	Object.assign(URL, { createObjectURL: vi.fn(() => "blob:media"), revokeObjectURL: vi.fn() });
	issueViewerToken = vi
		.fn()
		.mockResolvedValueOnce({ token: "viewer-token", expiresIn: 3600 })
		.mockResolvedValue({ token: "fresh-token", expiresIn: 3600 });
	actions.set("issueViewerToken", issueViewerToken);
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	actions.clear();
});

describe("<Image> with private media", () => {
	it("renders the blob fetched with the session header", async () => {
		renderWithDevultur(<Image media={privateImage} alt="ID" />);

		const image = await screen.findByRole("img", { name: "ID" });
		expect(image.getAttribute("src")).toBe("blob:media");
		expect(sessionHeaderOf(fetchMock.mock.calls[0]![1])).toEqual(expect.any(String));
	});

	it.each([
		["another session's token", mismatchResponse],
		["an expired token", expiredResponse],
	])("gets a new token once for %s, and renders the retried blob", async (_refused, refusal) => {
		fetchMock.mockResolvedValueOnce(refusal());
		renderWithDevultur(<Image media={privateImage} alt="ID" />);

		await screen.findByRole("img", { name: "ID" });
		await waitFor(() => expect(issueViewerToken).toHaveBeenCalledTimes(2));
		await new Promise((resolve) => setTimeout(resolve, 20));
		// Exactly the 401 and one 200: the fresh token must not re-run the fetch (no second download).
		expect(fetchMock.mock.calls.map(([url]) => new URL(url).searchParams.get("token"))).toEqual([
			"viewer-token",
			"fresh-token",
		]);
	});

	it("gets one new token for a page of images whose token expired, however far apart they are refused", async () => {
		let count = 0;
		fetchMock.mockImplementation(async (url) => {
			if (new URL(url).searchParams.get("token") !== "viewer-token") return new Response("bytes");
			count += 1;
			await new Promise((resolve) => setTimeout(resolve, count * 5));
			return expiredResponse();
		});
		const images = Array.from({ length: 8 }, (_, index) => ({ ...privateImage, id: `img${index}` }));
		renderWithDevultur(
			<div>
				{images.map((image) => (
					<Image key={image.id} media={image} alt="ID" />
				))}
			</div>,
		);

		await waitFor(() => expect(screen.getAllByRole("img", { name: "ID" })).toHaveLength(8));
		expect(issueViewerToken).toHaveBeenCalledTimes(2);
	});

	it("waits for the first viewer token instead of fetching without one", async () => {
		let issueFirstToken: (value: unknown) => void = () => {};
		actions.set("issueViewerToken", () => new Promise((resolve) => (issueFirstToken = resolve)));
		renderWithDevultur(<Image media={privateImage} alt="ID" />);
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(fetchMock).not.toHaveBeenCalled();

		issueFirstToken({ token: "viewer-token", expiresIn: 3600 });

		await screen.findByRole("img", { name: "ID" });
		expect(fetchMock).toHaveBeenCalledOnce();
	});

	it("renders the fallback when the retry is refused too, without a second re-issue", async () => {
		fetchMock.mockImplementation(async () => mismatchResponse());
		renderWithDevultur(<Image media={privateImage} alt="ID" fallback={<p>No image</p>} />);

		await waitFor(() => expect(issueViewerToken).toHaveBeenCalledTimes(2));
		expect(await screen.findByText("No image")).toBeTruthy();
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(issueViewerToken).toHaveBeenCalledTimes(2);
	});
});

describe("<DownloadLink> with private media", () => {
	it("downloads the blob fetched with the session header, re-issuing once on a 401 session_mismatch", async () => {
		const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
		renderWithDevultur(<DownloadLink media={privateFile}>Download</DownloadLink>);
		await waitFor(() => expect(issueViewerToken).toHaveBeenCalledOnce());
		fetchMock.mockResolvedValueOnce(mismatchResponse());

		fireEvent.click(screen.getByRole("link", { name: "Download" }));

		await waitFor(() => expect(click).toHaveBeenCalledOnce());
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(fetchMock.mock.calls[0]![0]).toContain("token=viewer-token");
		expect(fetchMock.mock.calls[1]![0]).toContain("token=fresh-token");
		expect(sessionHeaderOf(fetchMock.mock.calls[1]![1])).toEqual(expect.any(String));
		expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:media");
		click.mockRestore();
	});
});

describe("a child's layout effect, in the commit that changes tokenArgs", () => {
	it("reads captions with the new token, never the previous one", async () => {
		actions.set("issueViewerToken", async (args) => ({
			token: `${(args as { file: string }).file}-token`,
			expiresIn: 300,
		}));
		const video: DevulturMedia = { id: "v1", kind: "video", visibility: "private" };
		function Captions() {
			const { getCaptionsText } = useDevultur();
			React.useLayoutEffect(() => {
				void getCaptionsText(video, "es");
			}, [getCaptionsText]);
			return null;
		}
		const oneVideo = (file: string) => (
			<DevulturViewerProvider baseUrl={BASE_URL} issueViewerToken={"issueViewerToken" as never} tokenArgs={{ file }}>
				<Captions />
			</DevulturViewerProvider>
		);
		const view = render(oneVideo("a"));
		await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
		fetchMock.mockClear();

		view.rerender(oneVideo("b"));

		await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
		const tokens = fetchMock.mock.calls.map(([url]) => new URL(url).searchParams.get("token"));
		expect(tokens).toEqual(["b-token", "b-token"]);
	});
});

describe("a press on <DownloadLink> before the viewer token", () => {
	interface Issuance {
		args: unknown;
		resolve: (value: unknown) => void;
		reject: (error: Error) => void;
	}
	let issuances: Issuance[];
	let saved: string[];
	const onDownloadError = vi.fn();
	const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
	const press = () => fireEvent.click(screen.getByRole("link", { name: "Download" }));

	/** The link under a provider of its own, as one nested around a single file. */
	const oneFile = (file: string, lazyToken = false) => (
		<DevulturViewerProvider
			baseUrl={BASE_URL}
			issueViewerToken={"issueViewerToken" as never}
			tokenArgs={{ file }}
			lazyToken={lazyToken}
		>
			<DownloadLink media={{ ...privateFile, id: file, filename: `${file}.pdf` }} onDownloadError={onDownloadError}>
				Download
			</DownloadLink>
		</DevulturViewerProvider>
	);

	beforeEach(() => {
		issuances = [];
		saved = [];
		onDownloadError.mockReset();
		actions.set(
			"issueViewerToken",
			(args) => new Promise((resolve, reject) => issuances.push({ args, resolve, reject })),
		);
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
			saved.push(this.download);
		});
	});

	afterEach(() => vi.restoreAllMocks());

	it.each([
		["", false],
		[" with lazyToken", true],
	])("waits for the issuance in flight and downloads once, however many times it's pressed%s", async (_mode, isLazy) => {
		render(oneFile("a", isLazy));
		press();
		press();
		await settle();
		press();
		expect(issuances).toHaveLength(1);
		expect(fetchMock).not.toHaveBeenCalled();

		issuances[0]!.resolve({ token: "a-token", expiresIn: 300 });
		await settle();
		expect(fetchMock.mock.calls.map(([url]) => new URL(url).searchParams.get("token"))).toEqual(["a-token"]);
		expect(saved).toEqual(["a.pdf"]);
		expect(issuances).toHaveLength(1);
		expect(onDownloadError).not.toHaveBeenCalled();
	});

	it("reports token_unavailable, without fetching, when that issuance fails, and asks again on the next press", async () => {
		render(oneFile("a"));
		press();
		issuances[0]!.reject(new Error("The connection was lost"));
		await settle();
		expect(onDownloadError.mock.calls.map(([error]) => error.code)).toEqual(["token_unavailable"]);
		expect(fetchMock).not.toHaveBeenCalled();
		expect(issuances).toHaveLength(1);

		press();
		issuances[1]!.resolve({ token: "a-token", expiresIn: 300 });
		await settle();
		expect(saved).toEqual(["a.pdf"]);
		expect(onDownloadError).toHaveBeenCalledOnce();
	});

	it("gets another token for one that expired, asking on each press until one comes", async () => {
		render(oneFile("a"));
		issuances[0]!.resolve({ token: "old-token", expiresIn: 300 });
		await settle();
		fetchMock.mockImplementation(async (url) =>
			new URL(url).searchParams.get("token") === "old-token" ? expiredResponse() : new Response("bytes"),
		);

		press();
		await settle();
		issuances[1]!.reject(new Error("The connection was lost"));
		await settle();
		expect(onDownloadError.mock.calls.map(([error]) => error)).toMatchObject([{ code: "http_error", status: 401 }]);

		press();
		await settle();
		issuances[2]!.resolve({ token: "new-token", expiresIn: 300 });
		await settle();
		expect(saved).toEqual(["a.pdf"]);
		expect(onDownloadError).toHaveBeenCalledOnce();
	});

	it("reports http_error without a status when the connection is lost, before the answer or halfway", async () => {
		render(oneFile("a"));
		issuances[0]!.resolve({ token: "a-token", expiresIn: 300 });
		await settle();
		fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		press();
		await settle();
		const halfway = new ReadableStream({ start: (controller) => controller.error(new TypeError("network error")) });
		fetchMock.mockResolvedValueOnce(new Response(halfway));
		press();
		await settle();
		const failures = onDownloadError.mock.calls.map(([error]) => [error.code, error.status]);
		expect(failures).toEqual([
			["http_error", undefined],
			["http_error", undefined],
		]);
		expect(saved).toEqual([]);
	});

	it("downloads at once on a press after the token, and again on the next one", async () => {
		render(oneFile("a"));
		press();
		issuances[0]!.resolve({ token: "a-token", expiresIn: 300 });
		await settle();
		press();
		await settle();
		expect(saved).toEqual(["a.pdf", "a.pdf"]);
		expect(issuances).toHaveLength(1);
	});

	it("takes the press on the next file while the previous one still waits, never with its token", async () => {
		const view = render(oneFile("a"));
		press();
		view.rerender(oneFile("b"));
		press();
		expect(issuances.map(({ args }) => args)).toMatchObject([{ file: "a" }, { file: "b" }]);
		issuances[0]!.resolve({ token: "a-token", expiresIn: 300 });
		issuances[1]!.resolve({ token: "b-token", expiresIn: 300 });
		await settle();
		expect(saved).toEqual(["b.pdf"]);
		expect(fetchMock.mock.calls.map(([url]) => new URL(url).searchParams.get("token"))).toEqual(["b-token"]);
		// The press on the first file ends too: its token was dropped.
		expect(onDownloadError.mock.calls.map(([error]) => error.code)).toEqual(["token_unavailable"]);
	});
});
