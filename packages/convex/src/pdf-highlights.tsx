import type React from "react";
import type { PdfHighlight, PdfViewport } from "./pdf-render";

const percent = (fraction: number) => `${fraction * 100}%`;

interface PdfPageHighlightsProps {
	highlights: readonly PdfHighlight[];
	/** The canvas's size in CSS pixels: the page can be narrower than its container. */
	pageSize: PdfViewport;
}

/**
 * The highlighted areas over a page's canvas. Opaque boxes in one multiplied layer: the text stays black, and areas
 * that overlap don't get darker. Decorative, so hidden from screen readers, which get the page's text.
 */
export function PdfPageHighlights({ highlights, pageSize }: PdfPageHighlightsProps) {
	const layerStyle: React.CSSProperties = {
		position: "absolute",
		top: 0,
		left: 0,
		width: pageSize.width,
		height: pageSize.height,
		maxWidth: "100%",
		overflow: "hidden",
		pointerEvents: "none",
		mixBlendMode: "multiply",
	};
	return (
		<div aria-hidden="true" style={layerStyle}>
			{highlights.map(({ page, x, y, width, height }) => (
				<div
					key={[page, x, y, width, height].join("|")}
					data-pdf-highlight=""
					style={{
						position: "absolute",
						left: percent(x),
						top: percent(y),
						width: percent(width),
						height: percent(height),
						background: "var(--devultur-pdf-highlight, #fff3a3)",
					}}
				/>
			))}
		</div>
	);
}
