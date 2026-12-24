// pdf.js reads JBIG2, CCITT (black and white scans) and JPEG 2000 images with decoders that it ships as separate files.
import type { PdfWasmUrl } from "./pdf-render";

const WASM_START = [0x00, 0x61, 0x73, 0x6d];

function decoderUrl(wasmUrl: PdfWasmUrl | undefined, filename: string): string | undefined {
	return typeof wasmUrl === "string" ? `${wasmUrl}${filename}` : wasmUrl?.[filename];
}

async function fetchFile(url: string): Promise<Uint8Array> {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	return new Uint8Array(await response.arrayBuffer());
}

async function fetchDecoder(url: string): Promise<Uint8Array> {
	const file = await fetchFile(url);
	// A development server or a single-page app answers a missing file with its HTML and a 200.
	if (!WASM_START.every((byte, index) => file[index] === byte)) throw new Error("It isn't a WebAssembly file");
	return file;
}

/** The folders given to `getDocument`, by the name of their parameter: `wasmUrl`, `cMapUrl`, `standardFontDataUrl`. */
type PdfjsFolders = Readonly<Record<string, string | null | undefined>>;

/**
 * The `BinaryDataFactory` that pdf.js asks for its files. It says when a decoder is missing, because pdf.js only leaves
 * the image out of the page, with a warning in the console. An app's loader may wrap `getDocument` to add folders of its
 * own: those are used as pdf.js would.
 */
export function decoderFactory(wasmUrl: PdfWasmUrl | undefined, onMissingDecoder?: (error: Error) => void) {
	return class {
		#folders: PdfjsFolders;

		constructor(folders: PdfjsFolders = {}) {
			this.#folders = folders;
		}

		async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
			const folder = this.#folders[kind];
			if (kind !== "wasmUrl") {
				// Character maps and standard fonts, which nobody gave a folder for.
				if (!folder) throw new Error(`${filename} isn't available`);
				return fetchFile(`${folder}${filename}`);
			}
			const url = decoderUrl(folder ?? wasmUrl, filename);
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
