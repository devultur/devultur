import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { hasOtherColorSpace, isTurnedByMetadata, shownDimensions } from "./source-traits";

type Bytes = Uint8Array<ArrayBuffer>;
const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));
const u32 = (value: number) => [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
const bytesOf = (...parts: Array<ArrayLike<number>>) =>
	new Uint8Array(parts.flatMap((part) => [...Array.from(part)])) as Bytes;

const SRGB = [0.4361, 0.2225, 0.0139, 0.3851, 0.7169, 0.0971];
const DISPLAY_P3 = [0.5151, 0.2412, -0.0011, 0.2919, 0.6922, 0.0419];

const fixed = (values: number[]) => values.flatMap((value) => u32(Math.round(value * 65_536) >>> 0));
const gammaCurve = (gamma: number) => [...ascii("curv"), ...u32(0), ...u32(1), Math.floor(gamma), (gamma % 1) * 256];
const formulaCurve = (kind: number, values: number[]) => [...ascii("para"), ...u32(0), 0, kind, 0, 0, ...fixed(values)];
const SRGB_FORMULA = formulaCurve(3, [2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045]);

/** An RGB profile with only its red, its green and a tone curve. */
function profile(colorants: number[], curve: number[] = SRGB_FORMULA, space = "RGB "): Bytes {
	const header = new Array(128).fill(0);
	header.splice(16, 4, ...ascii(space));
	const color = (values: number[]) => [...ascii("XYZ "), ...u32(0), ...fixed(values)];
	const tags = { rXYZ: color(colorants.slice(0, 3)), gXYZ: color(colorants.slice(3)), rTRC: curve };
	let start = 128 + 4 + 12 * 3;
	const table = Object.entries(tags).flatMap(([name, data]) => {
		const entry = [...ascii(name), ...u32(start), ...u32(data.length)];
		start += data.length;
		return entry;
	});
	return bytesOf(header, u32(3), table, ...Object.values(tags));
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (type: string, data: ArrayLike<number>) =>
	bytesOf(PNG_SIGNATURE, u32(data.length), ascii(type), data, u32(0), u32(0), ascii("IEND"), u32(0));
const pngWithProfile = (icc: Bytes) => png("iCCP", bytesOf(ascii("ICC Profile"), [0, 0], deflateSync(icc)));
const jpeg = (marker: number, segment: Bytes) => {
	const size = segment.length + 2;
	return bytesOf([0xff, 0xd8, 0xff, marker, size >> 8, size & 255], segment, [0xff, 0xda, 0, 2]);
};
const jpegWithProfile = (icc: Bytes) => jpeg(0xe2, bytesOf(ascii("ICC_PROFILE\0"), [1, 1], icc));
const webp = (type: string, data: ArrayLike<number>) => {
	const size = u32(data.length).reverse();
	return bytesOf(ascii("RIFF"), u32(0), ascii("WEBP"), ascii(type), size, data);
};
const avif = (type: string, data: ArrayLike<number>) =>
	bytesOf(u32(8), ascii("ftyp"), u32(8 + data.length), ascii(type), data);

describe("hasOtherColorSpace", () => {
	it.each<[string, (icc: Bytes) => Bytes]>([
		["image/png", pngWithProfile],
		["image/jpeg", jpegWithProfile],
		["image/webp", (icc) => webp("ICCP", icc)],
		["image/avif", (icc) => avif("colr", bytesOf(ascii("prof"), icc))],
	])("tells a Display P3 %s from an sRGB one", async (contentType, imageWith) => {
		expect(await hasOtherColorSpace(imageWith(profile(DISPLAY_P3)), contentType)).toBe(true);
		expect(await hasOtherColorSpace(imageWith(profile(SRGB)), contentType)).toBe(false);
	});

	it("reads the coded color space of a PNG and an AVIF", async () => {
		expect(await hasOtherColorSpace(png("cICP", [12, 13, 0, 1]), "image/png")).toBe(true);
		expect(await hasOtherColorSpace(png("cICP", [1, 13, 0, 1]), "image/png")).toBe(false);
		const nclx = (primaries: number, curve = 13) =>
			avif("colr", bytesOf(ascii("nclx"), [0, primaries, 0, curve, 0, 0, 128]));
		const HDR_CURVE = 16;
		expect(await hasOtherColorSpace(nclx(1, HDR_CURVE), "image/avif")).toBe(true);
		expect(await hasOtherColorSpace(nclx(12), "image/avif")).toBe(true);
		expect(await hasOtherColorSpace(nclx(1), "image/avif")).toBe(false);
	});

	it.each<[string, number[], boolean]>([
		["sRGB's formula", SRGB_FORMULA, false],
		["a gamma of 2.2", gammaCurve(2.2), false],
		["a gamma of 1.8", gammaCurve(1.8), true],
		["BT.709's formula", formulaCurve(3, [1 / 0.45, 1 / 1.099, 0.099 / 1.099, 1 / 4.5, 0.081]), true],
		["a straight line", [...ascii("curv"), ...u32(0), ...u32(0)], true],
		["one that can't be read", ascii("what is this"), true],
	])("compares the tone curve too: %s", async (_name, curve, expected) => {
		expect(await hasOtherColorSpace(pngWithProfile(profile(SRGB, curve)), "image/png")).toBe(expected);
	});

	it("reads a table of a curve in its middle", async () => {
		const table = Array.from({ length: 1025 }, (_, index) => Math.round(65_535 * (index / 1024) ** 2.2));
		const curve = [
			...ascii("curv"),
			...u32(0),
			...u32(table.length),
			...table.flatMap((value) => [value >> 8, value & 255]),
		];
		expect(await hasOtherColorSpace(pngWithProfile(profile(SRGB, curve)), "image/png")).toBe(false);
	});

	it("doesn't inflate more of a profile than it reads", async () => {
		const bomb = png(
			"iCCP",
			bytesOf(ascii("ICC Profile"), [0, 0], deflateSync(Buffer.alloc(200_000_000), { level: 1 })),
		);
		const before = process.memoryUsage().rss;
		expect(await hasOtherColorSpace(bomb, "image/png")).toBe(true);
		expect(process.memoryUsage().rss - before).toBeLessThan(50_000_000);
	});

	it("reads a file full of empty chunks one by one", async () => {
		const bytes = new Uint8Array(12_000_000) as Bytes;
		bytes.set(PNG_SIGNATURE);
		expect(await hasOtherColorSpace(bytes, "image/png")).toBe(false);
	});

	it("takes an image without a profile as sRGB, and a gray or a broken profile as another space", async () => {
		expect(await hasOtherColorSpace(png("IDAT", []), "image/png")).toBe(false);
		expect(await hasOtherColorSpace(pngWithProfile(profile([], [], "GRAY")), "image/png")).toBe(true);
		expect(await hasOtherColorSpace(png("iCCP", [65, 0, 0, 1, 2, 3]), "image/png")).toBe(true);
	});
});

const exif = (orientation: number) =>
	bytesOf(ascii("MM"), [0, 42], u32(8), [0, 1], [0x01, 0x12, 0, 3], u32(1), [0, orientation, 0, 0], u32(0));

it("knows the size a phone's JPEG is shown at", () => {
	const shown = (orientation: number) =>
		shownDimensions(jpeg(0xe1, bytesOf(ascii("Exif\0\0"), exif(orientation))), "image/jpeg", { width: 40, height: 30 });
	expect(shown(6)).toEqual({ width: 30, height: 40 });
	expect(shown(3)).toEqual({ width: 40, height: 30 });
});

describe("isTurnedByMetadata", () => {
	it("reads the EXIF of a PNG and a WebP", () => {
		expect(isTurnedByMetadata(png("eXIf", exif(6)), "image/png")).toBe(true);
		expect(isTurnedByMetadata(png("eXIf", exif(1)), "image/png")).toBe(false);
		expect(isTurnedByMetadata(webp("EXIF", bytesOf(ascii("Exif\0\0"), exif(8))), "image/webp")).toBe(true);
	});

	it("reads the rotation and the mirror of an AVIF", () => {
		expect(isTurnedByMetadata(avif("irot", [1]), "image/avif")).toBe(true);
		expect(isTurnedByMetadata(avif("irot", [0]), "image/avif")).toBe(false);
		expect(isTurnedByMetadata(avif("imir", [0]), "image/avif")).toBe(true);
	});

	it("leaves a JPEG to its codec, which applies it", () => {
		expect(isTurnedByMetadata(jpegWithProfile(profile(SRGB)), "image/jpeg")).toBe(false);
	});
});
