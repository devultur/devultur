"use client";

import React from "react";
import type { DevulturMedia } from "@devultur/core";
import { pageCapError, renderFailedError } from "./media-fetch";
import { useMediaResource } from "./media-resource";
import { usePdfjs } from "./pdf-context";
import { PdfPageHighlights } from "./pdf-highlights";
import { useIsVisible, usePageRender, usePageSize, usePdfDocument } from "./pdf-hooks";
import type { PdfDocument, PdfHighlight, PdfjsModule, PdfViewport, PdfWasmUrl } from "./pdf-render";
import type { PreviewLabels } from "./preview-labels";

/** Renders `<Preview>`'s fallback for what caused it: a fetch, network or render error, or the `maxPages` cap. */
export type RenderFallback = (error: Error) => React.ReactNode;

/** Hidden from sight, read by screen readers: the canvas carries no text of its own. */
export const VISUALLY_HIDDEN: React.CSSProperties = {
	position: "absolute",
	width: 1,
	height: 1,
	margin: -1,
	padding: 0,
	overflow: "hidden",
	clip: "rect(0 0 0 0)",
	whiteSpace: "nowrap",
	border: 0,
};

/** A small file can declare millions of pages; one element each would hang the tab. */
const DEFAULT_MAX_PAGES = 500;

const NO_HIGHLIGHTS: readonly PdfHighlight[] = [];

const A4_STYLE: React.CSSProperties = { aspectRatio: "1 / 1.4142", maxWidth: "100%" };

/** The body as fetched: pdf.js and the iframe fallback both start from these bytes, so there's no second fetch. */
export const keepBytes = (bytes: Uint8Array<ArrayBuffer>) => bytes;

/** What a PDF's view takes, wherever its bytes come from. */
export interface PdfViewProps {
	renderFallback: RenderFallback;
	loading: React.ReactNode;
	labels: PreviewLabels;
	className?: string;
	pdfWorkerSrc?: string;
	maxPages?: number;
	initialPage?: number;
	highlights?: readonly PdfHighlight[];
}

export interface PdfPreviewProps extends PdfViewProps {
	media: DevulturMedia;
	expectedType: string;
	maxBytes: number;
	title?: string;
}

/** A media's PDF, fetched and shown in a `PdfBytesView`. */
export function PdfPreview({ media, expectedType, maxBytes, title, ...viewProps }: PdfPreviewProps) {
	const { value: bytes, error } = useMediaResource(media, {
		isEnabled: true,
		maxBytes,
		contentType: expectedType,
		decode: keepBytes,
	});
	const label = title ?? media.filename ?? viewProps.labels.untitledPdf;
	return <PdfBytesView {...viewProps} bytes={bytes} error={error} label={label} />;
}

interface PdfBytesViewProps extends PdfViewProps {
	/** `null` while they load. */
	bytes: Uint8Array<ArrayBuffer> | null;
	error: Error | null;
	label: string;
}

/** A PDF on canvases with pdf.js when a `PdfPreviewProvider` supplies it, else in the browser's viewer. */
export function PdfBytesView(props: PdfBytesViewProps) {
	const { bytes, error, label, renderFallback, loading, labels, className, pdfWorkerSrc, initialPage } = props;
	const pdfjsState = usePdfjs(pdfWorkerSrc);
	if (error) return <>{renderFallback(error)}</>;
	if (!bytes || pdfjsState.status === "loading") return <>{loading}</>;
	if (pdfjsState.status === "unavailable") {
		return <PdfFrame bytes={bytes} label={label} className={className} initialPage={initialPage} />;
	}
	return (
		<PdfCanvasDocument
			pdfjs={pdfjsState.pdfjs}
			workerSrc={pdfjsState.workerSrc}
			wasmUrl={pdfjsState.wasmUrl}
			bytes={bytes}
			label={label}
			className={className}
			renderFallback={renderFallback}
			loading={loading}
			labels={labels}
			maxPages={props.maxPages ?? DEFAULT_MAX_PAGES}
			initialPage={initialPage}
			highlights={props.highlights}
		/>
	);
}

interface PdfCanvasDocumentProps {
	pdfjs: PdfjsModule;
	workerSrc?: string;
	wasmUrl?: PdfWasmUrl;
	bytes: Uint8Array;
	label: string;
	className?: string;
	renderFallback: RenderFallback;
	loading: React.ReactNode;
	labels: PreviewLabels;
	maxPages: number;
	initialPage?: number;
	highlights?: readonly PdfHighlight[];
}

/** `initialPage` as one of the pages shown; `null` when there's nothing to scroll to. */
function openingPage(initialPage: number | undefined, shownPageCount: number): number | null {
	if (initialPage === undefined || !Number.isFinite(initialPage)) return null;
	return Math.min(Math.max(1, Math.trunc(initialPage)), shownPageCount);
}

function PdfCanvasDocument(props: PdfCanvasDocumentProps) {
	const { pdfjs, workerSrc, wasmUrl, bytes, label, className, renderFallback, loading, labels, maxPages } = props;
	const { initialPage, highlights = NO_HIGHLIGHTS } = props;
	const { document, error } = usePdfDocument({ pdfjs, bytes, workerSrc, wasmUrl });
	const containerRef = React.useRef<HTMLDivElement>(null);
	// Measured once the container exists; pages wait for it so none renders twice.
	const [width, setWidth] = React.useState<number | null>(null);

	React.useLayoutEffect(() => {
		if (document) setWidth(containerRef.current?.clientWidth ?? 0);
	}, [document]);

	const shownPageCount = document ? Math.min(document.numPages, Math.max(1, maxPages)) : 0;
	const opensAt = document ? openingPage(initialPage, shownPageCount) : null;
	// The pages above it hold their place at its size, so drawing them later doesn't move it in a document of one size.
	const openingSize = usePageSize(document, opensAt, width);
	const isMeasured = width !== null && (opensAt === null || openingSize !== undefined);
	useOpeningScroll({ containerRef, document, pageNumber: isMeasured ? opensAt : null });

	if (error) return <>{renderFallback(renderFailedError(error))}</>;
	if (!document) return <>{loading}</>;
	const isTruncated = shownPageCount < document.numPages;
	const pageNumbers = Array.from({ length: shownPageCount }, (_, index) => index + 1);
	return (
		<div
			ref={containerRef}
			role="document"
			aria-label={labels.document(label, document.numPages)}
			className={className}
		>
			{isMeasured &&
				pageNumbers.map((pageNumber) => (
					<PdfPageView
						key={pageNumber}
						document={document}
						pageNumber={pageNumber}
						width={width}
						expectedSize={openingSize ?? null}
						highlights={highlights.filter((highlight) => highlight.page === pageNumber)}
						label={labels.page(pageNumber, document.numPages)}
					/>
				))}
			{isTruncated && (
				<p>
					{labels.pageCap(shownPageCount, document.numPages)}{" "}
					{renderFallback(pageCapError(shownPageCount, document.numPages))}
				</p>
			)}
		</div>
	);
}

interface OpeningScrollOptions {
	containerRef: React.RefObject<HTMLElement | null>;
	document: PdfDocument | null;
	/** `null` while there's nothing to scroll to. */
	pageNumber: number | null;
}

/** Scrolls once per document and page number: to the page's first highlight, or to the page when it has none. */
function useOpeningScroll({ containerRef, document, pageNumber }: OpeningScrollOptions) {
	React.useLayoutEffect(() => {
		if (!document || pageNumber === null) return;
		const page = containerRef.current?.querySelector(`[data-pdf-page="${pageNumber}"]`);
		const target = page?.querySelector("[data-pdf-highlight]") ?? page;
		target?.scrollIntoView({ block: "start", behavior: "instant" });
	}, [containerRef, document, pageNumber]);
}

interface PdfPageViewProps {
	document: PdfDocument;
	pageNumber: number;
	width: number;
	/** The size its placeholder takes; `null` → A4's shape. */
	expectedSize: PdfViewport | null;
	highlights: readonly PdfHighlight[];
	label: string;
}

// A page renders once it nears the viewport; until then a placeholder holds its place in the scroll.
function PdfPageView({ document, pageNumber, width, expectedSize, highlights, label }: PdfPageViewProps) {
	const pageRef = React.useRef<HTMLElement>(null);
	const canvasRef = React.useRef<HTMLCanvasElement>(null);
	const isVisible = useIsVisible(pageRef);
	const { isRendered, text, size } = usePageRender({
		document,
		pageNumber,
		canvasRef,
		width,
		isEnabled: isVisible,
		shouldExtractText: true,
	});
	const placeholderStyle = expectedSize ? { height: expectedSize.height } : A4_STYLE;
	const pageSize = size ?? expectedSize;
	return (
		<section
			ref={pageRef}
			aria-label={label}
			data-pdf-page={pageNumber}
			style={{
				position: "relative",
				...(isRendered ? {} : placeholderStyle),
			}}
		>
			<canvas ref={canvasRef} style={{ display: "block", maxWidth: "100%" }} />
			{pageSize && highlights.length > 0 && <PdfPageHighlights highlights={highlights} pageSize={pageSize} />}
			{text && <p style={VISUALLY_HIDDEN}>{text}</p>}
		</section>
	);
}

interface PdfFrameProps {
	bytes: Uint8Array<ArrayBuffer>;
	label: string;
	className?: string;
	initialPage?: number;
}

// `<iframe>` over `<object type="application/pdf">`: the blob's type is already forced to `application/pdf`, so
// `<object>`'s `type` adds nothing, while `<iframe>` loads like a navigation in every browser (iOS Safari shows only
// a first-page image in an `<object>`) and takes a `title` as its accessible name.
// No `sandbox`: Chrome refuses to load its PDF viewer in a sandboxed frame and Firefox's viewer needs scripts, so a
// sandbox breaks every PDF. The protection is the type: a blob typed `application/pdf` opens in the browser's PDF
// viewer, never as HTML, so a non-PDF body fails to parse instead of running script in the app's origin.
// `no-referrer`: the viewer never learns the app page that framed the document.
function PdfFrame({ bytes, label, className, initialPage }: PdfFrameProps) {
	const [objectUrl, setObjectUrl] = React.useState<string | null>(null);

	React.useEffect(() => {
		const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
		setObjectUrl(url);
		return () => URL.revokeObjectURL(url);
	}, [bytes]);

	if (!objectUrl) return null;
	// The browsers' viewers read the page from the fragment; iOS Safari's ignores it.
	const src = initialPage === undefined ? objectUrl : `${objectUrl}#page=${initialPage}`;
	return <iframe src={src} title={label} referrerPolicy="no-referrer" className={className} />;
}
