import { execFileSync } from "node:child_process";
import { getEventListeners } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { afterEach, describe, expect, it, vi } from "vitest";
import { extractPdfText, type PdfTextOptions } from "./documents";
import { japaneseFont, syntheticPdf, textAt } from "./synthetic-pdf";

// Synthetic text, three rotated copies, a monochrome CCITT scan and a blank page.
const fixture = (name: string) => readFileSync(new URL(`../test/fixtures/${name}.pdf`, import.meta.url));
const bytes = fixture("mixed");

it("extracts native text without transferring the input and flags image-only or empty pages", async () => {
	const before = Buffer.from(bytes);
	const result = await extractPdfText(bytes);
	expect(bytes).toEqual(before);
	expect(result.pageCount).toBe(6);
	expect(result.pages.map((page) => page.requiresOcr)).toEqual([false, false, false, false, true, true]);
	expect(result.pages[0].lines[0].text).toBe("Sample 01");
	expect(
		result.pages[0].lines.flatMap((line) => line.items).some((item) => item.text === "123,45" && item.x > 150),
	).toBe(true);
	expect(result.pages[4].lines).toEqual([]);
});

it("keeps every box in the displayed page after rotation", async () => {
	const { pages } = await extractPdfText(bytes);
	expect(pages.slice(0, 4).map((p) => [p.number, p.width, p.height, p.rotation])).toEqual([
		[1, 320, 240, 0],
		[2, 240, 320, 90],
		[3, 320, 240, 180],
		[4, 240, 320, 270],
	]);
	const [original, right, half, left] = pages.map((p) => p.lines[0]);
	expect(original.x).toBeCloseTo(20);
	expect(right.y).toBeCloseTo(original.x);
	expect(right.x + right.width).toBeCloseTo(240 - original.y);
	expect(half.x + half.width).toBeCloseTo(320 - original.x);
	expect(left.x).toBeCloseTo(original.y);
	expect(left.y + left.height).toBeCloseTo(320 - original.x);
});
it("opens protected documents only with a supplied password, without retaining it", async () => {
	const encrypted = fixture("protected");
	await expect(extractPdfText(encrypted)).rejects.toMatchObject({ code: "password_required" });
	await expect(extractPdfText(encrypted, { password: "wrong" })).rejects.toMatchObject({ code: "incorrect_password" });
	const result = await extractPdfText(encrypted, { password: "test-only" });
	expect(result.pages[0].lines[0].text).toBe("Sample 01");
	expect(JSON.stringify(result)).not.toContain("test-only");
	await expect(extractPdfText(encrypted)).rejects.toMatchObject({ code: "password_required" });
});
it.each([
	{ maxBytes: 5 },
	{ maxPages: 2 },
	{ maxItems: 1 },
	{ maxCharacters: 3 },
])("rejects the whole result at a limit %o", async (options) => {
	await expect(extractPdfText(bytes, options)).rejects.toMatchObject({ code: "limit_exceeded" });
});

describe("a page with far more text than asked for", () => {
	// 20,000 pieces: PDF.js fills its buffer and waits for a reader.
	const long = syntheticPdf({
		content: Array.from({ length: 20_000 }, (_, index) => textAt("9", index % 390, 280 - (index % 270), 4)).join("\n"),
	});

	it.each([{ maxItems: 1 }, { maxCharacters: 30 }])("stops at %o", async (options) => {
		await expect(extractPdfText(long, options)).rejects.toMatchObject({ code: "limit_exceeded" });
	}, 5000);

	it("stops when it's aborted halfway or out of time, and the next extraction works", async () => {
		const controller = new AbortController();
		const pending = extractPdfText(long, { signal: controller.signal });
		// The app's own timers get their turn while it reads.
		setTimeout(() => controller.abort(), 30);
		await expect(pending).rejects.toMatchObject({ code: "aborted" });
		await expect(extractPdfText(long, { timeoutMs: 5 })).rejects.toMatchObject({ code: "timeout" });
		expect((await extractPdfText(bytes)).pageCount).toBe(6);
	}, 5000);
});

it("gives the app a turn on every page, even where the clock stands still while it reads", async () => {
	const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now());
	let turnCount = 0;
	const turns = setInterval(() => turnCount++, 0);
	try {
		await extractPdfText(bytes);
	} finally {
		clearInterval(turns);
		clock.mockRestore();
	}
	expect(turnCount).toBeGreaterThanOrEqual(5);
});

it("can stop an active extraction, or one not started", async () => {
	const controller = new AbortController();
	const pending = extractPdfText(bytes, { signal: controller.signal });
	controller.abort();
	await expect(pending).rejects.toMatchObject({ code: "aborted" });
	await expect(extractPdfText(bytes, { signal: controller.signal })).rejects.toMatchObject({ code: "aborted" });
});

it("refuses invalid limits and malformed PDFs", async () => {
	await expect(extractPdfText(bytes, { maxPages: NaN })).rejects.toThrow(RangeError);
	await expect(extractPdfText(new Uint8Array(0))).rejects.toMatchObject({ code: "invalid_pdf" });
	await expect(extractPdfText(new TextEncoder().encode("not a PDF"))).rejects.toMatchObject({ code: "invalid_pdf" });
	await expect(extractPdfText(bytes.subarray(0, 300))).rejects.toMatchObject({ code: "invalid_pdf" });
});

describe("PDF.js itself", () => {
	afterEach(() => {
		vi.doUnmock("pdfjs-dist/legacy/build/pdf.mjs");
		vi.resetModules();
	});

	const extractWith = async (pdfjs: () => object) => {
		vi.resetModules();
		vi.doMock("pdfjs-dist/legacy/build/pdf.mjs", pdfjs);
		return (await import("./documents")).extractPdfText;
	};

	it("is told apart from a bad document when it isn't there", async () => {
		const extract = await extractWith(() => {
			throw new Error("Cannot find package 'pdfjs-dist'");
		});
		await expect(extract(bytes)).rejects.toMatchObject({ code: "unavailable" });
	});

	it("never holds the caller past the timeout when its worker doesn't start", async () => {
		const forever = new Promise<never>(() => {});
		const destroy = vi.fn(() => forever);
		const terminate = vi.fn();
		class PDFWorker {
			promise = forever;
			destroy = terminate;
		}
		const extract = await extractWith(() => ({
			GlobalWorkerOptions: { workerSrc: "/pdf.worker.mjs" },
			PDFWorker,
			getDocument: () => ({ promise: forever, destroy }),
		}));
		await expect(extract(bytes, { timeoutMs: 20 })).rejects.toMatchObject({ code: "timeout" });
		expect(destroy).toHaveBeenCalledOnce();
		expect(terminate).toHaveBeenCalledOnce();
	}, 2000);

	it("reads one document after another, or two at once, through the app's own worker", async () => {
		const { GlobalWorkerOptions } = await import("pdfjs-dist/legacy/build/pdf.mjs");
		// @ts-expect-error It ships no types.
		const { WorkerMessageHandler } = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
		const { port1, port2 } = new MessageChannel();
		WorkerMessageHandler.initializeFromPort(port2);
		port1.start();
		port2.start();
		vi.stubGlobal("Worker", MessagePort);
		GlobalWorkerOptions.workerPort = port1 as unknown as Worker;
		try {
			const { extractPdfText: extract } = await import("./documents");
			for (let round = 0; round < 3; round++) expect((await extract(bytes)).pageCount).toBe(6);
			// Nor does one cut short leave anything behind on it, whatever it was waiting for.
			const japanese = syntheticPdf(
				{ content: "BT /F2 20 Tf 100 200 Td <9280884C> Tj ET", fonts: "/F2 6 0 R" },
				japaneseFont("UniJIS-UTF16-H", 7),
			);
			const isIdle = () => expect(getEventListeners(port1, "message")).toHaveLength(1);
			await vi.waitFor(isIdle);
			const readCMap = () => new Promise<never>(() => {});
			await expect(extract(japanese, { readCMap, timeoutMs: 50 })).rejects.toMatchObject({ code: "timeout" });
			await vi.waitFor(isIdle);
			// Some start as others end.
			const short = syntheticPdf({ content: textAt("Total", 20, 100) });
			const overlapping: ReturnType<typeof extract>[] = [];
			for (let index = 0; index < 40; index++) {
				overlapping.push(extract(short, { timeoutMs: 3000 }));
				await new Promise((resolve) => setImmediate(resolve));
			}
			const texts = (await Promise.all(overlapping)).map(({ pages }) => pages[0]?.lines[0]?.text);
			expect(new Set(texts)).toEqual(new Set(["Total"]));
		} finally {
			GlobalWorkerOptions.workerPort = null;
			vi.unstubAllGlobals();
			port1.close();
		}
	});
});

it("reads what it was given, whatever the caller does with it next", async () => {
	// Newer than the types this package compiles with.
	const Resizable = ArrayBuffer as unknown as new (
		length: number,
		options: { maxByteLength: number },
	) => ArrayBuffer & { resize: (length: number) => void };
	const buffer = new Resizable(1, { maxByteLength: bytes.byteLength });
	const grown = extractPdfText(new Uint8Array(buffer), { maxBytes: 1 });
	buffer.resize(bytes.byteLength);
	new Uint8Array(buffer).set(bytes);
	await expect(grown).rejects.toMatchObject({ code: "invalid_pdf" });

	const { signal } = new AbortController();
	const remove = vi.spyOn(signal, "removeEventListener");
	const options: PdfTextOptions = { signal };
	const pending = extractPdfText(bytes, options);
	options.signal = undefined;
	await pending;
	expect(remove).toHaveBeenCalledOnce();
});

it("renders actual ink on the CCITT page before handing it to an OCR adapter", async () => {
	const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
	const { fileURLToPath } = await import("node:url");
	const wasmUrl = fileURLToPath(new URL("../node_modules/pdfjs-dist/wasm/", import.meta.url));
	const task = getDocument({ data: new Uint8Array(bytes), wasmUrl, stopAtErrors: true });
	try {
		const pdf = await task.promise;
		const page = await pdf.getPage(5);
		const viewport = page.getViewport({ scale: 1 });
		const factory = pdf.canvasFactory as {
			create(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D };
		};
		const target = factory.create(viewport.width, viewport.height);
		await page.render({ canvas: target.canvas, viewport }).promise;
		const pixels = target.context.getImageData(20, 20, 100, 100).data;
		expect(pixels.some((value: number) => value < 128)).toBe(true);
		expect(pixels.some((value: number, index: number) => index % 4 === 0 && value > 200)).toBe(true);
	} finally {
		await task.destroy();
	}
});

it("reads in a bundle, where PDF.js can't find its worker's file", async () => {
	const directory = mkdtempSync(join(tmpdir(), "documents-bundle-"));
	const outfile = join(directory, "app.mjs");
	try {
		await build({
			stdin: {
				contents: `import { extractPdfText } from "./documents";
					const bytes = Uint8Array.from(atob("${bytes.toString("base64")}"), (character) => character.charCodeAt(0));
					console.log((await extractPdfText(bytes)).pages[0].lines[0].text);`,
				resolveDir: fileURLToPath(new URL(".", import.meta.url)),
			},
			bundle: true,
			format: "esm",
			platform: "node",
			logLevel: "error",
			outfile,
		});
		expect(execFileSync(process.execPath, [outfile], { cwd: directory, encoding: "utf8" }).trim()).toBe("Sample 01");
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}, 30_000);

it("refuses a page it can only read in part", async () => {
	const damaged = syntheticPdf({ content: `${textAt("Total", 20, 100)} /Missing Do ${textAt("123.45", 80, 100)}` });
	await expect(extractPdfText(damaged)).rejects.toMatchObject({ code: "invalid_pdf" });
});
