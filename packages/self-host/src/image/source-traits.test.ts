import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { hasOtherColorSpace, isTurnedByMetadata } from "./source-traits";

type Bytes = Uint8Array<ArrayBuffer>;
const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));
const u32 = (value: number) => [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
const bytesOf = (...parts: Array<ArrayLike<number>>) =>
	new Uint8Array(parts.flatMap((part) => [...Array.from(part)])) as Bytes;

const SRGB = [0.4361, 0.2225, 0.0139, 0.3851, 0.7169, 0.0971];
const DISPLAY_P3 = [0.5151, 0.2412, -0.0011, 0.2919, 0.6922, 0.0419];

/** An RGB profile with only its red and green. */
function profile(colorants: number[], space = "RGB "): Bytes {
	const header = new Array(128).fill(0);
	header.splice(16, 4, ...ascii(space));
	const fixed = (values: number[]) => values.flatMap((value) => u32(Math.round(value * 65_536) >>> 0));
	const tag = (values: number[]) => [...ascii("XYZ "), ...u32(0), ...fixed(values)];
	const table = [...u32(2), ...ascii("rXYZ"), ...u32(156), ...u32(20), ...ascii("gXYZ"), ...u32(176), ...u32(20)];
	return bytesOf(header, table, tag(colorants.slice(0, 3)), tag(colorants.slice(3)));
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (type: string, data: ArrayLike<number>) =>
	bytesOf(PNG_SIGNATURE, u32(data.length), ascii(type), data, u32(0), u32(0), ascii("IEND"), u32(0));
const pngWithProfile = (icc: Bytes) => png("iCCP", bytesOf(ascii("ICC Profile"), [0, 0], deflateSync(icc)));
const jpegWithProfile = (icc: Bytes) => {
	const segment = bytesOf(ascii("ICC_PROFILE\0"), [1, 1], icc);
	const size = segment.length + 2;
	return bytesOf([0xff, 0xd8, 0xff, 0xe2, size >> 8, size & 255], segment, [0xff, 0xda, 0, 2]);
};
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
		const nclx = (primaries: number) => avif("colr", bytesOf(ascii("nclx"), [0, primaries, 0, 13, 0, 0, 128]));
		expect(await hasOtherColorSpace(nclx(12), "image/avif")).toBe(true);
		expect(await hasOtherColorSpace(nclx(1), "image/avif")).toBe(false);
	});

	it("takes an image without a profile as sRGB, a gray one too, and a broken profile as another space", async () => {
		expect(await hasOtherColorSpace(png("IDAT", []), "image/png")).toBe(false);
		expect(await hasOtherColorSpace(pngWithProfile(profile([], "GRAY")), "image/png")).toBe(false);
		expect(await hasOtherColorSpace(png("iCCP", [65, 0, 0, 1, 2, 3]), "image/png")).toBe(true);
	});
});

describe("isTurnedByMetadata", () => {
	const exif = (orientation: number) =>
		bytesOf(ascii("MM"), [0, 42], u32(8), [0, 1], [0x01, 0x12, 0, 3], u32(1), [0, orientation, 0, 0], u32(0));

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
