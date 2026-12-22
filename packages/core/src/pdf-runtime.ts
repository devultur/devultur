// PDF.js itself: how it loads, its worker, and the files it asks for.
import { PdfExtractionError, type PdfTextOptions } from "./documents";

/** PDF.js, reading in this thread unless the app gave it a worker: a bundle can't find the worker's file by itself. */
export async function loadPdfJs() {
	const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
	const { workerPort, workerSrc } = pdfjs.GlobalWorkerOptions;
	// The second is what PDF.js sets itself in Node.
	if (!workerPort && (!workerSrc || workerSrc === "./pdf.worker.mjs")) {
		// @ts-expect-error It ships no types. Loading it is enough: PDF.js looks for it before its file.
		await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
	}
	return pdfjs;
}

type PdfJs = Awaited<ReturnType<typeof loadPdfJs>>;

/**
 * The worker to read with, and how to leave it. PDF.js would close the app's own `workerPort` with every document, and
 * refuse the next one meanwhile.
 */
export function workerFor({ GlobalWorkerOptions, PDFWorker }: PdfJs) {
	const port = GlobalWorkerOptions.workerPort;
	const worker = port ? PDFWorker.create({ port, verbosity: 0 }) : new PDFWorker({ verbosity: 0 });
	let isReady = false;
	worker.promise.then(
		() => {
			isReady = true;
		},
		() => {},
	);
	const leave = async (task: { destroy: () => Promise<void> } | undefined) => {
		const closing = task?.destroy().catch(() => {});
		// The document can't close before its worker starts, which it may never do.
		if (isReady) await closing;
		if (!port) worker.destroy();
	};
	return { worker, leave };
}

// How every CMap file starts, after a byte of its own. A server may answer a missing one with a page that says so.
const CMAP_START = [0xe0, 0x52, ...new TextEncoder().encode("Copyright")];
const isCMap = (file: Uint8Array) => CMAP_START.every((byte, index) => file[index + 1] === byte);

const DECODERS = ["jbig2.wasm", "openjpeg.wasm"];
const WASM_START = [0x00, 0x61, 0x73, 0x6d];
let decoders: Map<string, Uint8Array> | undefined;

/**
 * Reads the decoders of scanned images, once for all documents. Before PDF.js asks for them: it would remember for good
 * one it couldn't have, and draw those scans as blank pages.
 */
export async function loadDecoders(readWasm: PdfTextOptions["readWasm"]): Promise<void> {
	if (decoders) return;
	try {
		const files = await Promise.all(
			DECODERS.map(async (name) => {
				const file = new Uint8Array((await readWasm?.(name)) ?? []);
				if (!WASM_START.every((byte, index) => file[index] === byte)) throw new Error("Not a decoder");
				return [name, file] as const;
			}),
		);
		decoders = new Map(files);
	} catch {
		throw new PdfExtractionError("decoder_missing");
	}
}

/** Hands PDF.js the files it asks for, and notes a CMap it can't have: PDF.js only drops that font's text. */
export function fileReader(readCMap: PdfTextOptions["readCMap"], stopped: Promise<never>) {
	const missing = { isAny: false };
	class PdfFiles {
		async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
			const decoder = kind === "wasmUrl" && decoders?.get(filename);
			if (decoder) return decoder.slice();
			// The rest (standard fonts, color profiles) only matters to draw a page just as its author wanted.
			if (kind !== "cMapUrl") throw new Error("Not needed to read text");
			try {
				// PDF.js closes nothing while it waits for one.
				const file = readCMap && new Uint8Array(await Promise.race([readCMap(filename), stopped]));
				if (file && isCMap(file)) return file;
			} catch {}
			missing.isAny = true;
			throw new Error("CMap not available");
		}
	}
	return { missing, PdfFiles };
}
