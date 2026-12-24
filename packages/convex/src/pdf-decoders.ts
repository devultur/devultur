// pdf.js reads JBIG2, CCITT (black and white scans) and JPEG 2000 images with decoders that it ships as separate files.
import type { PdfWasmUrl } from "./pdf-render";

const WASM_START = [0x00, 0x61, 0x73, 0x6d];

function decoderUrl(wasmUrl: PdfWasmUrl | undefined, filename: string): string | undefined {
	return typeof wasmUrl === "string" ? `${wasmUrl}${filename}` : wasmUrl?.[filename];
}

async function fetchDecoder(url: string): Promise<Uint8Array> {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	const file = new Uint8Array(await response.arrayBuffer());
	// A development server or a single-page app answers a missing file with its HTML and a 200.
	if (!WASM_START.every((byte, index) => file[index] === byte)) throw new Error("It isn't a WebAssembly file");
	return file;
}

/**
 * The `BinaryDataFactory` that pdf.js asks for its files. It says when a decoder is missing, because pdf.js only leaves
 * the image out of the page, with a warning in the console.
 */
export function decoderFactory(wasmUrl: PdfWasmUrl | undefined, onMissingDecoder?: (error: Error) => void) {
	return class {
		async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
			// Character maps and standard fonts: the browser's own fonts are used instead.
			if (kind !== "wasmUrl") throw new Error(`${filename} isn't available`);
			const url = decoderUrl(wasmUrl, filename);
			try {
				if (!url) throw new Error("No URL for it");
				return await fetchDecoder(url);
			} catch (cause) {
				const error = new Error(
					`pdf.js couldn't load ${filename}, which this PDF's images need${url ? `, from ${url}` : ""}. Set \`wasmUrl\` on \`PdfPreviewProvider\`.`,
					{ cause },
				);
				onMissingDecoder?.(error);
				throw error;
			}
		}
	};
}
