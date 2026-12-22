// End to end: synthetic scans → extractPdfText with OCR → reconstructPdfTable. Counts the cells that come out exact, in
// their row and column, without telling the extractor where they are.

import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { extractPdfText, reconstructPdfTable } from "../../packages/core/dist/documents.js";
import { type Engine, localOcr } from "./local.mts";

const core = createRequire(new URL("../../packages/core/package.json", import.meta.url));
const pdfjs = core.resolve("pdfjs-dist/package.json");
// PDF.js's own canvas, which Node.js needs to draw a page.
const { createCanvas, PDFDocument } = createRequire(pdfjs)("@napi-rs/canvas");
const readWasm = (filename: string) => readFile(new URL(`wasm/${filename}`, `file://${pdfjs}`));

const PAGE = { width: 595, height: 842 };
const DESCRIPTIONS = ["Compra en supermercado", "Pago de servicios", "Transferencia recibida", "Abono a cuenta"];
const SHORT_DESCRIPTIONS = ["Compra", "Pago", "Transferencia", "Abono"];
// Text starts at the first two and amounts end at the others.
const COLUMNS = [45, 130, 420, 540];
const SCENARIOS = {
	clean: {},
	"tilted 0.7°": { angle: 0.012 },
	"tilted 2°": { angle: 0.035 },
	blurred: { angle: 0.006, blur: 1.4 },
	"digital header": { hasDigitalHeader: true },
	"150 dpi": { dpi: 150 },
	"one-word cells, 1.5°": { angle: 0.026, descriptions: SHORT_DESCRIPTIONS },
	"one-word cells, -3°": { angle: -0.052, descriptions: SHORT_DESCRIPTIONS },
	"close columns, 2°": { angle: 0.035, descriptions: SHORT_DESCRIPTIONS, columns: [45, 125, 290, 365] },
	"spaced thousands": { thousands: " " },
	"spaced thousands, monospaced": { thousands: " ", font: "DejaVu Sans Mono", columns: [35, 120, 420, 540] },
	"minus apart, monospaced": { hasMinus: true, font: "DejaVu Sans Mono", columns: [35, 120, 420, 540] },
} satisfies Record<string, Scenario>;

interface Scenario {
	angle?: number;
	blur?: number;
	dpi?: number;
	hasDigitalHeader?: boolean;
	descriptions?: string[];
	columns?: number[];
	thousands?: string;
	hasMinus?: boolean;
	font?: string;
}

/** The same numbers on every run. */
function random(seed: number) {
	let state = seed + 1;
	return (limit: number) => {
		state = (state * 48_271) % 2_147_483_647;
		return state % limit;
	};
}

function rowsOf(seed: number, count: number, { descriptions = DESCRIPTIONS, thousands = ".", hasMinus }: Scenario) {
	const next = random(seed);
	return Array.from({ length: count }, (_, index) => {
		const amount = (1000 + next(900_000_000)) / 100;
		const digits = amount.toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
		const text = (hasMinus && next(3) === 0 ? "- " : "") + digits.replaceAll(".", thousands);
		const isCredit = next(5) === 0;
		const day = String(1 + (index % 28)).padStart(2, "0");
		return [`${day}/10/2026`, descriptions[next(4)], isCredit ? null : text, isCredit ? text : null];
	});
}
type Row = ReturnType<typeof rowsOf>[number];

function scanOf(rows: Row[], scenario: Scenario): Uint8Array {
	const { angle = 0, blur = 0, dpi = 200, hasDigitalHeader, columns = COLUMNS, font = "DejaVu Sans" } = scenario;
	const scale = dpi / 72;
	const canvas = createCanvas(Math.round(PAGE.width * scale), Math.round(PAGE.height * scale));
	const context = canvas.getContext("2d");
	context.fillStyle = "white";
	context.fillRect(0, 0, canvas.width, canvas.height);
	context.scale(scale, scale);
	// Around the middle, or the foot of the page would leave it.
	context.translate(PAGE.width / 2, PAGE.height / 2);
	context.rotate(angle);
	context.translate(-PAGE.width / 2, -PAGE.height / 2);
	if (blur) context.filter = `blur(${blur}px)`;
	context.fillStyle = "#222";
	context.font = `10px "${font}"`;
	for (const [index, row] of rows.entries()) {
		const y = 90 + index * 14;
		for (const [column, text] of row.entries()) {
			if (text === null || text === undefined) continue;
			// Amounts line up on the right, as statements do.
			const x = columns[column] ?? 0;
			context.fillText(text, column < 2 ? x : x - context.measureText(text).width, y);
		}
	}
	const pdf = new PDFDocument();
	const page = pdf.beginPage(PAGE.width, PAGE.height);
	page.drawImage(canvas, 0, 0, PAGE.width, PAGE.height);
	if (hasDigitalHeader) {
		page.font = '14px "DejaVu Sans"';
		page.fillStyle = "#222";
		page.fillText("Synthetic statement", 45, 50);
	}
	pdf.endPage();
	return pdf.close();
}

/** Engines lose some, and an application takes them out of an amount anyway. */
const withoutSpaces = (text?: string | null) => text?.replaceAll(" ", "") ?? null;

const region = { x: 0, y: 60, width: PAGE.width, height: PAGE.height };
// An engine, and part of a scenario's name to run only that.
const [engines = "tesseract", only] = process.argv.slice(2);
for (const engine of engines.split(",") as Engine[]) {
	const ocr = localOcr(engine);
	for (const [name, scenario] of Object.entries<Scenario>(SCENARIOS)) {
		if (only && !name.includes(only)) continue;
		const pages = await Promise.all(
			[0, 1, 2].map(async (seed) => {
				const rows = rowsOf(seed, 45, scenario);
				const { pages } = await extractPdfText(scanOf(rows, scenario), { ocr, readWasm, timeoutMs: 120_000 });
				const table = pages[0] && reconstructPdfTable(pages[0], { region });
				const read = table?.rows.map((row) => row.map((cell) => cell?.text ?? null)) ?? [];
				return { rows, read };
			}),
		);
		let [cells, exact, amounts, exactAmounts, exactRows] = [0, 0, 0, 0, 0];
		for (const { rows, read } of pages) {
			for (const [index, row] of rows.entries()) {
				const matches = row.map((text, column) => withoutSpaces(read[index]?.[column]) === withoutSpaces(text));
				cells += row.length;
				exact += matches.filter(Boolean).length;
				amounts += 1;
				// The value on its own side, and nothing on the other.
				if (matches[2] && matches[3]) exactAmounts++;
				if (matches.every(Boolean) && read.length === rows.length) exactRows++;
			}
		}
		console.log(
			engine,
			name,
			`cells ${exact}/${cells}`,
			`amounts ${exactAmounts}/${amounts}`,
			`rows ${exactRows}/${amounts}`,
			`read ${pages.map(({ read }) => read.length)}`,
		);
	}
}
