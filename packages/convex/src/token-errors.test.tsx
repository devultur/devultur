// @vitest-environment jsdom

import React from "react";
import type { DevulturMedia } from "@devultur/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakePdfjs, stubIntersectionObserver } from "./pdf-test-utils";

// The viewer token action is whatever the test sets: it can throw, return nothing, or return a token.
const { tokenAction } = vi.hoisted(() => ({ tokenAction: { current: async (): Promise<unknown> => null } }));
vi.mock("convex/react", () => ({
	useAction: () => () => tokenAction.current(),
	useMutation: () => vi.fn(),
	useQuery: () => undefined,
	useConvex: () => ({}),
}));

const {
	DevulturProvider,
	DownloadLink,
	Image,
	MediaFetchError,
	PdfPreviewProvider,
	PdfThumbnail,
	Preview,
	useDevultur,
} = await import("./react");
const { useMediaObjectUrl } = await import("./media-object-url");

const BASE_URL = "https://media.example";
const api = { issueViewerToken: "issueViewerToken", createUploadUrl: "createUploadUrl", deleteMedia: "deleteMedia" };
const privateFile = (filename: string): DevulturMedia => ({ id: "f1", kind: "file", visibility: "private", filename });

let latest: ReturnType<typeof useDevultur> | null = null;
function Probe() {
	latest = useDevultur();
	return null;
}

function renderWithProvider(element: React.ReactElement) {
	return render(
		<DevulturProvider api={api as never} baseUrl={BASE_URL}>
			<Probe />
			{element}
		</DevulturProvider>,
	);
}

const failingIssuance = () => {
	tokenAction.current = async () => {
		throw new Error("Not signed in");
	};
};
const workingIssuance = () => {
	tokenAction.current = async () => ({ token: "viewer-token", expiresIn: 3600 });
};

let fetchMock: ReturnType<typeof vi.fn<(url: string, init?: RequestInit) => Promise<Response>>>;

beforeEach(() => {
	fetchMock = vi.fn(async () => new Response("text body", { headers: { "Content-Type": "text/plain" } }));
	vi.stubGlobal("fetch", fetchMock);
	Object.assign(URL, { createObjectURL: vi.fn(() => "blob:preview"), revokeObjectURL: vi.fn() });
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	latest = null;
});

describe("token status", () => {
	it("goes from loading to ready", async () => {
		let resolveToken: (value: unknown) => void = () => {};
		tokenAction.current = () => new Promise((resolve) => (resolveToken = resolve));
		renderWithProvider(<span />);

		await waitFor(() => expect(latest?.tokenStatus).toBe("loading"));
		await act(async () => resolveToken({ token: "viewer-token", expiresIn: 3600 }));
		expect(latest?.tokenStatus).toBe("ready");
		expect(latest?.tokenError).toBeNull();
	});

	it("is an error when the action throws, and retryToken recovers it", async () => {
		failingIssuance();
		renderWithProvider(<span />);

		await waitFor(() => expect(latest?.tokenStatus).toBe("error"));
		expect(latest?.tokenError?.message).toBe("Not signed in");
		expect(latest?.token).toBeNull();

		workingIssuance();
		await act(async () => {
			await expect(latest!.retryToken()).resolves.toBe("viewer-token");
		});
		expect(latest?.tokenStatus).toBe("ready");
		expect(latest?.tokenError).toBeNull();
	});

	it("is an error when the action returns no token", async () => {
		tokenAction.current = async () => null;
		renderWithProvider(<span />);

		await waitFor(() => expect(latest?.tokenStatus).toBe("error"));
		expect(latest?.tokenError?.message).toMatch(/returned no token/);
	});

	it("doesn't retry a failed issuance on its own", async () => {
		const calls = vi.fn(async () => {
			throw new Error("down");
		});
		tokenAction.current = calls;
		renderWithProvider(<span />);

		await waitFor(() => expect(latest?.tokenStatus).toBe("error"));
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(calls).toHaveBeenCalledTimes(1);
	});
});

describe("a token the delivery refuses", () => {
	const isExpired = (url: string) => new URL(url).searchParams.get("token") === "viewer-token";
	const expired = () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
	const drawNotes = async () => {
		workingIssuance();
		renderWithProvider(
			<>
				<Preview media={privateFile("notes.txt")} />
				<DownloadLink media={privateFile("notes.txt")}>Download</DownloadLink>
			</>,
		);
		expect(await screen.findByText("text body")).toBeTruthy();
		fetchMock.mockImplementation(async (url) => (isExpired(url) ? expired() : new Response("text body")));
	};

	it("leaves what is drawn where it is when it expired and a later press gets no new one", async () => {
		await drawNotes();
		failingIssuance();

		fireEvent.click(screen.getByRole("link", { name: "Download" }));

		await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
		await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
		expect(screen.getByText("text body")).toBeTruthy();
		expect(latest?.tokenStatus).toBe("ready");
	});

	it("is dropped, unlike an expired one, when it's another session's and no new one comes", async () => {
		await drawNotes();
		const mismatch = { error: "Session mismatch", code: "session_mismatch" };
		fetchMock.mockImplementation(async () => new Response(JSON.stringify(mismatch), { status: 401 }));
		failingIssuance();

		fireEvent.click(screen.getByRole("link", { name: "Download" }));

		await waitFor(() => expect(latest?.tokenStatus).toBe("error"));
		expect(latest?.token).toBeNull();
	});

	const video: DevulturMedia = { id: "v1", kind: "video", visibility: "private" };

	it("is replaced for a video's captions too", async () => {
		await drawNotes();
		tokenAction.current = async () => ({ token: "fresh-token", expiresIn: 3600 });

		await act(async () => {
			await expect(latest!.getCaptionsText(video, "es")).resolves.toBe("text body");
		});
		expect(latest?.token).toBe("fresh-token");
	});

	it.each([
		["", { error: "Unauthorized" }],
		[" as another session's", { error: "Session mismatch", code: "session_mismatch" }],
	])("doesn't run an effect that reads captions again for each new token, all of them refused%s", async (_as, refusal) => {
		const issue = vi.fn(async () => ({ token: `token-${issue.mock.calls.length}`, expiresIn: 3600 }));
		tokenAction.current = issue;
		// Slow enough for the page to be drawn with each token.
		fetchMock.mockImplementation(async () => {
			await new Promise((resolve) => setTimeout(resolve, 5));
			return new Response(JSON.stringify(refusal), { status: 401 });
		});
		let runs = 0;
		function Captions() {
			const { getCaptionsText } = useDevultur();
			React.useEffect(() => {
				runs += 1;
				getCaptionsText(video, "es").catch(() => {});
			}, [getCaptionsText]);
			return null;
		}
		renderWithProvider(<Captions />);

		// Outside `act`, which would hold every render until the end.
		await waitFor(() => expect(issue).toHaveBeenCalledTimes(2));
		await new Promise((resolve) => setTimeout(resolve, 40));
		expect(issue).toHaveBeenCalledTimes(2);
		// On mount, and once the first token is there.
		expect(runs).toBe(2);
	});

	it("asks once where the captions stand in for a video that got no token", async () => {
		const issue = vi.fn(async (): Promise<unknown> => {
			throw new Error("Not allowed any more");
		});
		tokenAction.current = issue;
		function Captions() {
			const { getCaptionsText } = useDevultur();
			React.useEffect(() => {
				getCaptionsText(video, "es").catch(() => {});
			}, [getCaptionsText]);
			return <p>Captions</p>;
		}
		renderWithProvider(<Preview media={video} fallback={<Captions />} />);

		expect(await screen.findByText("Captions")).toBeTruthy();
		await new Promise((resolve) => setTimeout(resolve, 40));
		expect(issue).toHaveBeenCalledOnce();
	});

	it("reads the captions once a token comes, after none could be issued", async () => {
		const issue = vi.fn(async (): Promise<unknown> => {
			throw new Error("The connection was lost");
		});
		tokenAction.current = issue;
		const texts: string[] = [];
		const failures: unknown[] = [];
		function Captions() {
			const { getCaptionsText } = useDevultur();
			React.useEffect(() => {
				getCaptionsText(video, "es").then(
					(text) => texts.push(text),
					(error) => failures.push(error.code),
				);
			}, [getCaptionsText]);
			return null;
		}
		renderWithProvider(<Captions />);
		await waitFor(() => expect(failures).toEqual(["token_unavailable"]));
		expect(issue).toHaveBeenCalledOnce();
		expect(fetchMock).not.toHaveBeenCalled();

		workingIssuance();
		await act(async () => {
			await latest!.retryToken();
		});
		await waitFor(() => expect(texts).toEqual(["text body"]));
	});
});

describe("previews when the token can't be issued", () => {
	it("<Preview> renders its fallback with token_unavailable, then the file after a retry", async () => {
		failingIssuance();
		const fallback = vi.fn((error: InstanceType<typeof MediaFetchError> | null) => (
			<span>Unavailable: {error?.code}</span>
		));
		renderWithProvider(<Preview media={privateFile("notes.txt")} fallback={fallback} />);

		expect(await screen.findByText("Unavailable: token_unavailable")).toBeTruthy();
		expect(fetchMock).not.toHaveBeenCalled();

		workingIssuance();
		await act(async () => {
			await latest!.retryToken();
		});
		expect(await screen.findByText("text body")).toBeTruthy();
	});

	it("useMediaObjectUrl fails with token_unavailable without fetching", async () => {
		failingIssuance();
		let result: ReturnType<typeof useMediaObjectUrl> | null = null;
		function ObjectUrlProbe() {
			result = useMediaObjectUrl(privateFile("scan.png"));
			return null;
		}
		renderWithProvider(<ObjectUrlProbe />);

		await waitFor(() => expect((result?.error as { code?: string } | null)?.code).toBe("token_unavailable"));
		expect(result!.isLoading).toBe(false);
		expect((result!.error as Error).cause).toBeInstanceOf(Error);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("<Image> shows its fallback and reports token_unavailable", async () => {
		failingIssuance();
		const onLoadError = vi.fn();
		renderWithProvider(
			<Image
				media={{ ...privateFile("face.png"), kind: "image" }}
				alt="Face"
				fallback={<span>No image</span>}
				onLoadError={onLoadError}
			/>,
		);

		await waitFor(() => expect(onLoadError).toHaveBeenCalled());
		expect(onLoadError.mock.calls[0]![0]).toMatchObject({ code: "token_unavailable" });
		expect(screen.getByText("No image")).toBeTruthy();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("<PdfThumbnail> renders its fallback", async () => {
		failingIssuance();
		const { scrollIntoView } = stubIntersectionObserver();
		const fake = fakePdfjs();
		render(
			<DevulturProvider api={api as never} baseUrl={BASE_URL}>
				<Probe />
				<PdfPreviewProvider pdfjs={async () => fake.pdfjs}>
					<PdfThumbnail media={privateFile("invoice.pdf")} fallback={<span>PDF icon</span>} />
				</PdfPreviewProvider>
			</DevulturProvider>,
		);
		await waitFor(() => expect(latest?.tokenStatus).toBe("error"));
		await scrollIntoView();

		expect(await screen.findByText("PDF icon")).toBeTruthy();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("<DownloadLink> reports token_unavailable on click without fetching", async () => {
		failingIssuance();
		const onDownloadError = vi.fn();
		renderWithProvider(
			<DownloadLink media={privateFile("report.csv")} onDownloadError={onDownloadError}>
				Download
			</DownloadLink>,
		);
		await waitFor(() => expect(latest?.tokenStatus).toBe("error"));

		fireEvent.click(screen.getByText("Download"));

		await waitFor(() => expect(onDownloadError).toHaveBeenCalled());
		expect(onDownloadError.mock.calls[0]![0]).toMatchObject({ code: "token_unavailable" });
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
