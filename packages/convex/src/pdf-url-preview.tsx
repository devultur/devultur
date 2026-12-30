"use client";

import React from "react";
import { loadMedia, MediaFetchError, networkError } from "./media-fetch";
import { usePreviewLabels } from "./pdf-context";
import { PdfBytesView, type PdfViewProps, VISUALLY_HIDDEN } from "./pdf-preview";
import type { PreviewLabels } from "./preview-labels";

const DEFAULT_MAX_BYTES = 50 * 1024 * 1024;

export interface PdfUrlPreviewProps
	extends Pick<PdfViewProps, "className" | "highlights" | "initialPage" | "maxPages" | "pdfWorkerSrc"> {
	/** The PDF's address: one of your app's static files, or another origin that allows it with CORS. */
	src: string;
	/** Accessible name of the document. Default: `labels.untitledPdf`. */
	title?: string;
	/** Larger files render `fallback`. Default 50 MiB. */
	maxBytes?: number;
	/** Shown when the PDF can't be fetched or drawn, and after the `maxPages` note. Default: a link to `src`. */
	fallback?: React.ReactNode | ((error: MediaFetchError) => React.ReactNode);
	/** Shown while the PDF loads. Default: `labels.loading`, visually hidden, in a `role="status"`. */
	loading?: React.ReactNode;
	/** Overrides any string shown or announced; wins over `PdfPreviewProvider`'s `labels`. English by default. */
	labels?: Partial<PreviewLabels>;
}

interface LoadedPdf {
	requestKey: string;
	bytes: Uint8Array<ArrayBuffer> | null;
	error: Error | null;
}

function usePdfBytes(src: string, maxBytes: number): Pick<LoadedPdf, "bytes" | "error"> {
	const requestKey = `${maxBytes}|${src}`;
	const [loaded, setLoaded] = React.useState<LoadedPdf | null>(null);

	React.useEffect(() => {
		const controller = new AbortController();
		const settle = (result: Pick<LoadedPdf, "bytes" | "error">) => {
			if (!controller.signal.aborted) setLoaded({ requestKey, ...result });
		};
		loadMedia({
			buildUrl: () => src,
			token: null,
			sessionSecret: "",
			reissueToken: async () => null,
			retryToken: async () => null,
			isPrivate: false,
			signal: controller.signal,
			maxBytes,
			contentType: "application/pdf",
		}).then(
			({ bytes }) => settle({ bytes, error: null }),
			(error: unknown) => settle({ bytes: null, error: error instanceof Error ? error : new Error(String(error)) }),
		);
		return () => controller.abort();
	}, [requestKey, src, maxBytes]);

	if (loaded?.requestKey !== requestKey) return { bytes: null, error: null };
	return loaded;
}

/**
 * `<Preview>` for a PDF that isn't a Devultur media, such as a file your app serves. It needs no `DevulturProvider`.
 * The type is verified the same way: a body that isn't served as `application/pdf` renders `fallback`.
 *
 * @example
 * <PdfUrlPreview src="/documents/catalog.pdf" title="Catalog" initialPage={9} />
 */
export function PdfUrlPreview(props: PdfUrlPreviewProps) {
	const { src, title, maxBytes = DEFAULT_MAX_BYTES, fallback, loading, labels, ...viewProps } = props;
	const text = usePreviewLabels(labels);
	const { bytes, error } = usePdfBytes(src, maxBytes);
	const label = title ?? text.untitledPdf;

	const renderFallback = (cause: Error) => {
		const fetchError = cause instanceof MediaFetchError ? cause : networkError(cause);
		if (typeof fallback === "function") return fallback(fetchError);
		if (fallback !== undefined) return fallback;
		return (
			<a href={src} title={text.error(fetchError.code)}>
				{title ?? text.download}
			</a>
		);
	};
	const defaultLoading = (
		<span role="status" style={VISUALLY_HIDDEN}>
			{text.loading}
		</span>
	);
	return (
		<PdfBytesView
			{...viewProps}
			bytes={bytes}
			error={error}
			label={label}
			labels={text}
			renderFallback={renderFallback}
			loading={loading === undefined ? defaultLoading : loading}
		/>
	);
}
