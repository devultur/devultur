// @vitest-environment jsdom

import type React from "react";
import type { DevulturMedia } from "@devultur/core";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakePdfjs, stubIntersectionObserver } from "./pdf-test-utils";

vi.mock("convex/react", () => ({
	useAction: () => async () => ({ token: "viewer-token", expiresIn: 3600 }),
	useMutation: () => vi.fn(),
	useQuery: () => undefined,
	useConvex: () => ({}),
}));

const { DevulturProvider, PdfPreviewProvider, PdfUrlPreview, Preview } = await import("./react");

const api = { issueViewerToken: "issueViewerToken", createUploadUrl: "createUploadUrl", deleteMedia: "deleteMedia" };
const MEDIA: DevulturMedia = { id: "f1", kind: "file", visibility: "public", filename: "catalog.pdf" };
const SECTION = { page: 4, x: 0.1, y: 0.25, width: 0.8, height: 0.5 };

let fetchMock: ReturnType<typeof vi.fn<(url: string, init?: RequestInit) => Promise<Response>>>;
let scrolledTo: Array<{ element: Element; options: unknown }>;

beforeEach(() => {
	fetchMock = vi.fn(async () => new Response("%PDF-1.7", { headers: { "Content-Type": "application/pdf" } }));
	vi.stubGlobal("fetch", fetchMock);
	Object.assign(URL, { createObjectURL: vi.fn(() => "blob:preview"), revokeObjectURL: vi.fn() });
	scrolledTo = [];
	// jsdom has no scrolling.
	Element.prototype.scrollIntoView = function (options) {
		scrolledTo.push({ element: this, options });
	};
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

const withPdfjs = (element: React.ReactElement, pageCount = 6) => {
	const fake = fakePdfjs({ pageCount });
	const loader = async () => fake.pdfjs;
	const app = (child: React.ReactElement) => <PdfPreviewProvider pdfjs={loader}>{child}</PdfPreviewProvider>;
	const view = render(app(element));
	return { ...view, fake, update: (child: React.ReactElement) => view.rerender(app(child)) };
};

const page = (container: HTMLElement, pageNumber: number) =>
	container.querySelector<HTMLElement>(`[data-pdf-page="${pageNumber}"]`)!;

describe("the page a PDF opens at", () => {
	it("is scrolled to before any page is drawn, over placeholders of its own size", async () => {
		const observer = stubIntersectionObserver();
		const { container, fake } = withPdfjs(<PdfUrlPreview src="/catalog.pdf" initialPage={4} />);

		await waitFor(() => expect(scrolledTo).toHaveLength(1));
		expect(scrolledTo[0]).toEqual({
			element: page(container, 4),
			options: { block: "start", behavior: "instant" },
		});
		expect(fake.renderTasks).toHaveLength(0);
		expect(page(container, 1).style.height).toBe("800px");

		await observer.scrollIntoView();
		await screen.findByText("Text of page 4");
		expect(scrolledTo).toHaveLength(1);
	});

	it("shows its first highlight", async () => {
		const { container } = withPdfjs(<PdfUrlPreview src="/catalog.pdf" initialPage={4} highlights={[SECTION]} />);

		await waitFor(() => expect(scrolledTo).toHaveLength(1));
		expect(scrolledTo[0]?.element).toBe(page(container, 4).querySelector("[data-pdf-highlight]"));
	});

	it("is the last one shown for a number past it, and the first for one before it", async () => {
		const { container, update } = withPdfjs(<PdfUrlPreview src="/catalog.pdf" initialPage={99} />);
		await waitFor(() => expect(scrolledTo.at(-1)?.element).toBe(page(container, 6)));

		update(<PdfUrlPreview src="/catalog.pdf" initialPage={-2} />);
		await waitFor(() => expect(scrolledTo.at(-1)?.element).toBe(page(container, 1)));
	});

	it("doesn't scroll without one, nor for a number that isn't one", async () => {
		const { update } = withPdfjs(<PdfUrlPreview src="/catalog.pdf" />);
		await screen.findByText("Text of page 6");
		update(<PdfUrlPreview src="/catalog.pdf" initialPage={Number.NaN} />);
		await screen.findByText("Text of page 6");

		expect(scrolledTo).toHaveLength(0);
	});

	it("is in the address the browser's viewer opens, without pdf.js", async () => {
		const { container } = render(<PdfUrlPreview src="/catalog.pdf" title="Catalog" initialPage={4} />);

		await waitFor(() => expect(container.querySelector("iframe")?.getAttribute("src")).toBe("blob:preview#page=4"));
	});
});

describe("a PDF's highlights", () => {
	it("cover their area of their page alone, in <Preview> too", async () => {
		const { container } = withPdfjs(
			<DevulturProvider api={api as never} baseUrl="https://media.example">
				<Preview media={MEDIA} highlights={[SECTION, { ...SECTION, page: 5, y: 0 }]} />
			</DevulturProvider>,
		);
		await screen.findByText("Text of page 6");

		await waitFor(() => expect(container.querySelectorAll("[data-pdf-highlight]")).toHaveLength(2));
		const highlight = page(container, 4).querySelector<HTMLElement>("[data-pdf-highlight]");
		expect(highlight?.style).toMatchObject({ left: "10%", top: "25%", width: "80%", height: "50%" });
		expect(highlight?.parentElement?.style).toMatchObject({ width: "600px", height: "800px" });
		expect(page(container, 5).querySelectorAll("[data-pdf-highlight]")).toHaveLength(1);
	});
});

describe("<PdfUrlPreview>", () => {
	it("fetches the address once, with no DevulturProvider and no token", async () => {
		withPdfjs(<PdfUrlPreview src="/catalog.pdf" title="Catalog" />);

		await screen.findByRole("document", { name: "Catalog, 6 pages" });
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(fetchMock.mock.calls[0]?.[0]).toBe("/catalog.pdf");
		expect(fetchMock.mock.calls[0]?.[1]?.headers).toBeUndefined();
	});

	it("links to the file when it isn't served as a PDF", async () => {
		fetchMock.mockResolvedValue(new Response("<html>", { headers: { "Content-Type": "text/html" } }));
		withPdfjs(<PdfUrlPreview src="/catalog.pdf" title="Catalog" />);

		const link = await screen.findByRole("link", { name: "Catalog" });
		expect(link.getAttribute("href")).toBe("/catalog.pdf");
	});

	it("tells a fallback function why", async () => {
		fetchMock.mockResolvedValue(new Response("", { status: 404 }));
		withPdfjs(<PdfUrlPreview src="/gone.pdf" fallback={(error) => <p>{`${error.code} ${error.status}`}</p>} />);

		expect(await screen.findByText("http_error 404")).toBeTruthy();
	});
});
