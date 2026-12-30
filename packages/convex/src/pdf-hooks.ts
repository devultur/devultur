"use client";

import React from "react";
import {
	cssPageSize,
	isRenderCancelled,
	openPdf,
	type PdfDocument,
	type PdfjsModule,
	type PdfPage,
	type PdfRenderTask,
	type PdfViewport,
	type PdfWasmUrl,
	pageText,
	renderPage,
} from "./pdf-render";

/** `true` once the element has come within `rootMargin` of the viewport (and stays `true`). */
export function useIsVisible(ref: React.RefObject<Element | null>, rootMargin = "200px"): boolean {
	const [isVisible, setIsVisible] = React.useState(false);

	React.useEffect(() => {
		const element = ref.current;
		if (isVisible || !element) return;
		// No IntersectionObserver (old engines, some test environments): render eagerly.
		if (typeof IntersectionObserver === "undefined") {
			setIsVisible(true);
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (!entries.some((entry) => entry.isIntersecting)) return;
				setIsVisible(true);
				observer.disconnect();
			},
			{ rootMargin },
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, [ref, rootMargin, isVisible]);

	return isVisible;
}

export interface PdfDocumentState {
	document: PdfDocument | null;
	error: Error | null;
}

interface PdfDocumentOptions {
	pdfjs: PdfjsModule;
	bytes: Uint8Array;
	workerSrc?: string;
	wasmUrl?: PdfWasmUrl;
}

/** Opens `bytes` with pdf.js, and destroys the document (worker, fonts, caches) on change and unmount. */
export function usePdfDocument({ pdfjs, bytes, workerSrc, wasmUrl }: PdfDocumentOptions): PdfDocumentState {
	const [state, setState] = React.useState<PdfDocumentState & { bytes: Uint8Array | null }>({
		bytes: null,
		document: null,
		error: null,
	});

	React.useEffect(() => {
		let isCurrent = true;
		const onMissingDecoder = (error: Error) => {
			if (!isCurrent) return;
			console.warn(`[devultur] ${error.message}`);
			setState({ bytes, document: null, error });
		};
		const loadingTask = openPdf(pdfjs, bytes, { workerSrc, wasmUrl, onMissingDecoder });
		loadingTask.promise
			.then((document) => {
				if (isCurrent) setState({ bytes, document, error: null });
			})
			.catch((error: unknown) => {
				if (!isCurrent) return;
				setState({ bytes, document: null, error: error instanceof Error ? error : new Error(String(error)) });
			});
		return () => {
			isCurrent = false;
			void loadingTask.destroy();
		};
	}, [pdfjs, bytes, workerSrc, wasmUrl]);

	if (state.bytes !== bytes) return { document: null, error: null };
	return { document: state.document, error: state.error };
}

interface PageRenderOptions {
	document: PdfDocument | null;
	pageNumber: number;
	canvasRef: React.RefObject<HTMLCanvasElement | null>;
	/** CSS width of the canvas; 0 → the page's own width. */
	width: number;
	isEnabled: boolean;
	/** Also extract the page's text, for screen readers. */
	shouldExtractText?: boolean;
}

export interface PageRenderState {
	isRendered: boolean;
	text: string;
	/** The page's size in CSS pixels, once it's drawn. */
	size: PdfViewport | null;
}

/** Renders one page into `canvasRef` while enabled; cancels the render and frees the page on change and unmount. */
export function usePageRender(options: PageRenderOptions): PageRenderState {
	const { document, pageNumber, canvasRef, width, isEnabled, shouldExtractText = false } = options;
	const [state, setState] = React.useState<PageRenderState>({ isRendered: false, text: "", size: null });

	React.useEffect(() => {
		const canvas = canvasRef.current;
		if (!document || !isEnabled || !canvas) return;
		let isCurrent = true;
		let page: PdfPage | null = null;
		let renderTask: PdfRenderTask | null = null;

		const draw = async () => {
			page = await document.getPage(pageNumber);
			if (!isCurrent) return;
			const size = cssPageSize(page, width);
			renderTask = renderPage(page, canvas, width);
			await renderTask.promise;
			if (isCurrent) setState((previous) => ({ ...previous, isRendered: true, size }));
			if (!shouldExtractText) return;
			const text = await pageText(page);
			if (isCurrent) setState((previous) => ({ ...previous, text }));
		};
		draw().catch((error: unknown) => {
			if (isRenderCancelled(error) || !isCurrent) return;
			console.warn(`[devultur] PDF page ${pageNumber} failed to render`, error);
		});

		return () => {
			isCurrent = false;
			renderTask?.cancel();
			page?.cleanup();
		};
	}, [document, pageNumber, canvasRef, width, isEnabled, shouldExtractText]);

	return state;
}

/**
 * The size of page `pageNumber` in CSS pixels at `width` wide: `undefined` until it's known, `null` when it can't be
 * read. A `null` `pageNumber` asks for nothing.
 */
export function usePageSize(
	document: PdfDocument | null,
	pageNumber: number | null,
	width: number | null,
): PdfViewport | null | undefined {
	const requestKey = document && pageNumber !== null && width !== null ? `${pageNumber}|${width}` : null;
	const [measured, setMeasured] = React.useState<{
		document: PdfDocument;
		requestKey: string;
		size: PdfViewport | null;
	} | null>(null);

	React.useEffect(() => {
		if (!document || requestKey === null || pageNumber === null || width === null) return;
		let isCurrent = true;
		const settle = (size: PdfViewport | null) => {
			if (isCurrent) setMeasured({ document, requestKey, size });
		};
		document.getPage(pageNumber).then(
			(page) => settle(cssPageSize(page, width)),
			() => settle(null),
		);
		return () => {
			isCurrent = false;
		};
	}, [document, requestKey, pageNumber, width]);

	if (measured?.document !== document || measured?.requestKey !== requestKey) return undefined;
	return measured.size;
}
