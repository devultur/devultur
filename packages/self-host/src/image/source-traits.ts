// What the Worker's codecs would lose of an image that is stored converted, read from its header: they take the pixels as
// sRGB and drop the profile (a Display P3 red comes out as another red), and they only turn a JPEG by its EXIF. A delivery
// variant can live with it, because the original is still there; an upload that throws the original away can't.
import { fourCC, uint16BE, uint32BE, uint32LE } from "./dimensions";
import type { Dimensions } from "./transform-plan";

type Bytes = Uint8Array<ArrayBuffer>;
interface Chunk {
	type: string;
	data: Bytes;
}

const AVIF_HEADER_BYTES = 64 * 1024;
const START_OF_SCAN = 0xda;
const APP1 = 0xe1;
const EXIF_SIGNATURE = "Exif\0\0";
const APP2 = 0xe2;
const ICC_SIGNATURE = "ICC_PROFILE\0";
/** Enough for the table and the colors of a profile. A small file can inflate to gigabytes. */
const MAX_PROFILE_BYTES = 64 * 1024;

const latin1 = (bytes: Uint8Array) => String.fromCharCode(...bytes);

/** Whether its colors aren't sRGB, so its pixels need converting before the profile is dropped. */
export async function hasOtherColorSpace(bytes: Bytes, contentType: string): Promise<boolean> {
	if (contentType === "image/jpeg") return isWideProfile(jpegProfile(bytes));
	if (contentType === "image/webp") return isWideProfile(chunkOf(webpChunks(bytes), "ICCP"));
	if (contentType === "image/avif") return avifBoxes(bytes, "colr").some(isWideColorBox);
	if (contentType !== "image/png") return false;
	const coded = chunkOf(pngChunks(bytes), "cICP");
	if (coded) return !isSrgbCode(coded[0], coded[1]);
	return isWideProfile(await pngProfile(chunkOf(pngChunks(bytes), "iCCP")));
}

/** Whether it's shown turned or mirrored by a mark that the codecs don't apply. They do apply a JPEG's. */
export function isTurnedByMetadata(bytes: Bytes, contentType: string): boolean {
	if (contentType === "image/png") return isTurnedByExif(chunkOf(pngChunks(bytes), "eXIf"));
	if (contentType === "image/webp") return isTurnedByExif(chunkOf(webpChunks(bytes), "EXIF"));
	if (contentType !== "image/avif") return false;
	return avifBoxes(bytes, "irot").some(([angle]) => (angle & 3) !== 0) || avifBoxes(bytes, "imir").length > 0;
}

/** The size it's shown at: a JPEG's EXIF can turn it a quarter, and its codec applies it. */
export function shownDimensions(bytes: Bytes, contentType: string, stored: Dimensions): Dimensions {
	const isQuarterTurned =
		contentType === "image/jpeg" && exifOrientation(jpegSegment(bytes, APP1, EXIF_SIGNATURE)) >= 5;
	return isQuarterTurned ? { width: stored.height, height: stored.width } : stored;
}

function chunkOf(chunks: Iterable<Chunk>, type: string): Bytes | undefined {
	for (const chunk of chunks) if (chunk.type === type) return chunk.data;
	return undefined;
}

// One chunk at a time: a file can have millions of empty ones, and a list of them takes more memory than there is.
function* pngChunks(bytes: Bytes): Generator<Chunk> {
	for (let offset = 8; offset + 12 <= bytes.length; ) {
		const size = uint32BE(bytes, offset);
		yield { type: fourCC(bytes, offset + 4), data: bytes.subarray(offset + 8, offset + 8 + size) };
		offset += 12 + size;
	}
}

function* webpChunks(bytes: Bytes): Generator<Chunk> {
	for (let offset = 12; offset + 8 <= bytes.length; ) {
		const size = uint32LE(bytes, offset + 4);
		yield { type: fourCC(bytes, offset), data: bytes.subarray(offset + 8, offset + 8 + size) };
		offset += 8 + size + (size % 2);
	}
}

/** The contents of the header's boxes of that type, found by their name, as `ispe` is for the dimensions. */
function avifBoxes(bytes: Bytes, type: string): Bytes[] {
	const boxes: Bytes[] = [];
	const limit = Math.min(bytes.length - 4, AVIF_HEADER_BYTES);
	for (let offset = 4; offset < limit; offset += 1) {
		if (bytes[offset] !== type.charCodeAt(0) || fourCC(bytes, offset) !== type) continue;
		boxes.push(bytes.subarray(offset + 4, offset - 4 + uint32BE(bytes, offset - 4)));
	}
	return boxes;
}

/** The first part of the profile, which has its table and, but for odd ones, all its colors. After its number and count. */
const jpegProfile = (bytes: Bytes) => jpegSegment(bytes, APP2, ICC_SIGNATURE)?.subarray(2);

/** The first segment of that marker with that signature, without it. */
function jpegSegment(bytes: Bytes, wanted: number, signature: string): Bytes | undefined {
	for (let offset = 2; offset + 4 <= bytes.length && bytes[offset] === 0xff; ) {
		const marker = bytes[offset + 1];
		if (marker === START_OF_SCAN) return undefined;
		const size = uint16BE(bytes, offset + 2);
		const segment = bytes.subarray(offset + 4, offset + 2 + size);
		if (marker === wanted && latin1(segment.subarray(0, signature.length)) === signature)
			return segment.subarray(signature.length);
		offset += 2 + size;
	}
	return undefined;
}

/** `iCCP`: a name, a 0, the compression method and the profile in zlib. */
async function pngProfile(chunk: Bytes | undefined): Promise<Bytes | undefined> {
	if (!chunk) return undefined;
	const compressed = chunk.subarray(chunk.indexOf(0) + 2);
	const profile = new Uint8Array(MAX_PROFILE_BYTES);
	let size = 0;
	try {
		const inflated = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate"));
		for await (const part of streamParts(inflated)) {
			const fitting = part.subarray(0, MAX_PROFILE_BYTES - size);
			profile.set(fitting, size);
			size += fitting.length;
			if (size === MAX_PROFILE_BYTES) break;
		}
	} catch {
		return new Uint8Array();
	}
	return profile.subarray(0, size);
}

/** Leaving the loop cancels the stream. */
async function* streamParts(stream: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
	const reader = stream.getReader();
	try {
		for (let read = await reader.read(); !read.done; read = await reader.read()) yield read.value;
	} finally {
		await reader.cancel().catch(() => undefined);
	}
}

// ITU-T H.273 codes: BT.709 has sRGB's primaries, and browsers show its curve, and BT.601's, as sRGB's. 2 is "unspecified".
const SRGB_PRIMARIES = new Set([1, 2]);
const SRGB_CURVES = new Set([1, 2, 6, 13]);
const isSrgbCode = (primaries: number, curve: number) => SRGB_PRIMARIES.has(primaries) && SRGB_CURVES.has(curve);

function isWideColorBox(box: Bytes): boolean {
	const kind = fourCC(box, 0);
	if (kind === "prof" || kind === "rICC") return isWideProfile(box.subarray(4));
	return kind === "nclx" && !isSrgbCode(uint16BE(box, 4), uint16BE(box, 6));
}

// Where sRGB's red and green are, in the profile's space (XYZ under D50). Every other RGB space moves one of them.
const SRGB_COLORANTS = { rXYZ: [0.4361, 0.2225, 0.0139], gXYZ: [0.3851, 0.7169, 0.0971] };
/** The light of sRGB's half signal. A plain 2.2 gamma, 0.218, passes for it; 1.8 and 2.4 don't. */
const SRGB_MIDTONE = 0.214;
const TOLERANCE = 0.02;
const TAG_TABLE = 128;

/** A profile whose red, green or tone curve isn't sRGB's. A gray one has another curve, and one that can't be read counts too. */
function isWideProfile(profile: Bytes | undefined): boolean {
	if (!profile) return false;
	if (profile.length < TAG_TABLE + 4) return true;
	const midtone = curveMidtone(profileTag(profile, "rTRC"));
	if (midtone === null || Math.abs(midtone - SRGB_MIDTONE) > TOLERANCE) return true;
	return Object.entries(SRGB_COLORANTS).some(([tag, expected]) => {
		const colorant = profileTag(profile, tag);
		// `XYZ `, 4 reserved bytes and three numbers.
		if (!colorant || colorant.length < 20) return true;
		return expected.some((value, index) => Math.abs(value - fixedAt(colorant, 8 + index * 4)) > TOLERANCE);
	});
}

/** A signed 16.16 number. */
const fixedAt = (bytes: Bytes, offset: number) => (uint32BE(bytes, offset) | 0) / 65_536;

function profileTag(profile: Bytes, tag: string): Bytes | null {
	const count = Math.min(uint32BE(profile, TAG_TABLE), (profile.length - TAG_TABLE - 4) / 12);
	for (let index = 0; index < count; index += 1) {
		const entry = TAG_TABLE + 4 + index * 12;
		if (fourCC(profile, entry) !== tag) continue;
		const start = uint32BE(profile, entry + 4);
		const data = profile.subarray(start, start + uint32BE(profile, entry + 8));
		return data.length >= 12 ? data : null;
	}
	return null;
}

/** How much light the curve gives to half the signal. Null: it can't be read. */
function curveMidtone(curve: Bytes | null): number | null {
	if (!curve) return null;
	const kind = fourCC(curve, 0);
	if (kind === "curv") return tableMidtone(curve);
	return kind === "para" ? formulaMidtone(curve) : null;
}

/** `curv`: no entries is a straight line; one, a gamma in 8.8; more, a table. */
function tableMidtone(curve: Bytes): number | null {
	const count = uint32BE(curve, 8);
	if (count === 0) return 0.5;
	if (count === 1) return curve.length >= 14 ? 0.5 ** (uint16BE(curve, 12) / 256) : null;
	const middle = 12 + Math.floor((count - 1) / 2) * 2;
	return middle + 2 <= curve.length ? uint16BE(curve, middle) / 65_535 : null;
}

/** `para`: `(a·x + b)^g`, plus a constant in kinds 2 (`c`) and 4 (`e`). Half the signal is past the straight part of them all. */
function formulaMidtone(curve: Bytes): number | null {
	const kind = uint16BE(curve, 8);
	const counts = [1, 3, 4, 5, 7];
	const count = counts[kind];
	if (count === undefined || curve.length < 12 + count * 4) return null;
	const [gamma, a = 1, b = 0, c = 0, , e = 0] = Array.from({ length: count }, (_, index) =>
		fixedAt(curve, 12 + index * 4),
	);
	const constant = { 2: c, 4: e }[kind] ?? 0;
	return (a * 0.5 + b) ** gamma + constant;
}

const ORIENTATION_TAG = 0x0112;

const isTurnedByExif = (exif: Bytes | undefined) => exifOrientation(exif) > 1;

/** 1 is upright, and 5 to 8 are quarter turns. EXIF is a TIFF: its byte order, and a first directory of 12-byte entries. */
function exifOrientation(exif: Bytes | undefined): number {
	if (!exif) return 1;
	const tiff = latin1(exif.subarray(0, 4)) === "Exif" ? exif.subarray(6) : exif;
	if (tiff.length < 14) return 1;
	const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
	const isLittleEndian = latin1(tiff.subarray(0, 2)) === "II";
	const directory = view.getUint32(4, isLittleEndian);
	if (directory + 2 > tiff.length) return 1;
	const count = view.getUint16(directory, isLittleEndian);
	for (let index = 0; index < count; index += 1) {
		const entry = directory + 2 + index * 12;
		if (entry + 12 > tiff.length) return 1;
		if (view.getUint16(entry, isLittleEndian) !== ORIENTATION_TAG) continue;
		return view.getUint16(entry + 8, isLittleEndian);
	}
	return 1;
}
