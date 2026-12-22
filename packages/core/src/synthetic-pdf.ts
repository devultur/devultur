// For tests: small PDFs written by hand, so a test can say exactly how a page draws its text.

const encode = (text: string) => new TextEncoder().encode(text);

export interface SyntheticPage {
	content: string;
	/** Entries of the page's own dictionary, like `/Rotate 90`. */
	page?: string;
	/** Entries of its resources besides the font F1 (Helvetica). `obj(n)` in it is an extra object's reference. */
	fonts?: string;
	xObjects?: string;
}

/** A one-page PDF. `extras` are objects numbered from 6, which the page's resources can name. */
export function syntheticPdf({ content, page = "", fonts = "", xObjects = "" }: SyntheticPage, extras: string[] = []) {
	const stream = (dictionary: string, body: string) =>
		`<< ${dictionary} /Length ${encode(body).length} >>\nstream\n${body}\nendstream`;
	const objects = [
		"<< /Type /Catalog /Pages 2 0 R >>",
		"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
		`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] ${page} /Contents 4 0 R /Resources << /Font << /F1 5 0 R ${fonts} >> /XObject << ${xObjects} >> >> >>`,
		stream("", content),
		"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
		...extras,
	];
	let file = "%PDF-1.7\n";
	const offsets = objects.map((object, index) => {
		const offset = encode(file).length;
		file += `${index + 1} 0 obj\n${object}\nendobj\n`;
		return offset;
	});
	const xref = encode(file).length;
	file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
	for (const offset of offsets) file += `${String(offset).padStart(10, "0")} 00000 n \n`;
	file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
	return encode(file);
}

/** Text drawn at a point of the page, in PDF units from its bottom left. */
export const textAt = (text: string, x: number, y: number, size = 12) =>
	`BT /F1 ${size} Tf ${x} ${y} Td (${text}) Tj ET`;

/** A Form XObject: a piece of page with a content of its own, as invoice generators nest their cells. */
export const form = (content: string) =>
	`<< /Type /XObject /Subtype /Form /BBox [0 0 400 300] /Resources << /Font << /F1 5 0 R >> >> /Length ${encode(content).length} >>\nstream\n${content}\nendstream`;

/** A Japanese font read through a predefined CMap, horizontal or vertical (`-V`). */
export const japaneseFont = (cMap: string, descendant: number) => [
	`<< /Type /Font /Subtype /Type0 /BaseFont /KozMinPro-Regular /Encoding /${cMap} /DescendantFonts [${descendant} 0 R] >>`,
	`<< /Type /Font /Subtype /CIDFontType0 /BaseFont /KozMinPro-Regular /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 6 >> /DW 1000 /FontDescriptor ${descendant + 1} 0 R >>`,
	"<< /Type /FontDescriptor /FontName /KozMinPro-Regular /Flags 4 /FontBBox [0 -120 1000 880] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>",
];
