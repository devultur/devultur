// What the Worker's codecs would lose of an image that is stored converted, read from its header: they take the pixels as
// sRGB and drop the profile (a Display P3 red comes out as another red), and they only turn a JPEG by its EXIF. A delivery
// variant can live with it, because the original is still there; an upload that throws the original away can't.
import { fourCC, uint16BE, uint32BE, uint32LE } from "./dimensions";

type Bytes = Uint8Array<ArrayBuffer>;
interface Chunk {
	type: string;
	data: Bytes;
}

const AVIF_HEADER_BYTES = 64 * 1024;
const JPEG_ICC_SIGNATURE = "ICC_PROFILE\0";
const START_OF_SCAN = 0xda;
const APP2 = 0xe2;

const latin1 = (bytes: Uint8Array) => String.fromCharCode(...bytes);

/** Whether its colors aren't sRGB, so its pixels need converting before the profile is dropped. */
export async function hasOtherColorSpace(bytes: Bytes, contentType: string): Promise<boolean> {
	if (contentType === "image/jpeg") return isWideProfile(jpegProfile(bytes));
	if (contentType === "image/webp") return isWideProfile(chunkOf(webpChunks(bytes), "ICCP"));
	if (contentType === "image/avif") return avifBoxes(bytes, "colr").some(isWideColorBox);
	if (contentType !== "image/png") return false;
	const chunks = pngChunks(bytes);
	const codedPrimaries = chunkOf(chunks, "cICP")?.[0];
	if (codedPrimaries !== undefined) return codedPrimaries !== SRGB_PRIMARIES;
	return isWideProfile(await pngProfile(chunkOf(chunks, "iCCP")));
}

/** Whether it's shown turned or mirrored by a mark that the codecs don't apply. They do apply a JPEG's. */
export function isTurnedByMetadata(bytes: Bytes, contentType: string): boolean {
	if (contentType === "image/png") return isTurnedByExif(chunkOf(pngChunks(bytes), "eXIf"));
	if (contentType === "image/webp") return isTurnedByExif(chunkOf(webpChunks(bytes), "EXIF"));
	if (contentType !== "image/avif") return false;
	return avifBoxes(bytes, "irot").some(([angle]) => (angle & 3) !== 0) || avifBoxes(bytes, "imir").length > 0;
}

const chunkOf = (chunks: Chunk[], type: string) => chunks.find((chunk) => chunk.type === type)?.data;

function pngChunks(bytes: Bytes): Chunk[] {
	const chunks: Chunk[] = [];
	for (let offset = 8; offset + 12 <= bytes.length; ) {
		const size = uint32BE(bytes, offset);
		chunks.push({ type: fourCC(bytes, offset + 4), data: bytes.subarray(offset + 8, offset + 8 + size) });
		offset += 12 + size;
	}
	return chunks;
}

function webpChunks(bytes: Bytes): Chunk[] {
	const chunks: Chunk[] = [];
	for (let offset = 12; offset + 8 <= bytes.length; ) {
		const size = uint32LE(bytes, offset + 4);
		chunks.push({ type: fourCC(bytes, offset), data: bytes.subarray(offset + 8, offset + 8 + size) });
		offset += 8 + size + (size % 2);
	}
	return chunks;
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

/** The first part of the profile, which has its table and, but for odd ones, all its colors. */
function jpegProfile(bytes: Bytes): Bytes | undefined {
	for (let offset = 2; offset + 4 <= bytes.length && bytes[offset] === 0xff; ) {
		const marker = bytes[offset + 1];
		if (marker === START_OF_SCAN) return undefined;
		const size = uint16BE(bytes, offset + 2);
		const segment = bytes.subarray(offset + 4, offset + 2 + size);
		const signatureEnd = JPEG_ICC_SIGNATURE.length;
		if (marker === APP2 && latin1(segment.subarray(0, signatureEnd)) === JPEG_ICC_SIGNATURE)
			return segment.subarray(signatureEnd + 2);
		offset += 2 + size;
	}
	return undefined;
}

/** `iCCP`: a name, a 0, the compression method and the profile in zlib. */
async function pngProfile(chunk: Bytes | undefined): Promise<Bytes | undefined> {
	if (!chunk) return undefined;
	const compressed = chunk.subarray(chunk.indexOf(0) + 2);
	try {
		const inflated = new Response(compressed).body?.pipeThrough(new DecompressionStream("deflate"));
		return new Uint8Array(await new Response(inflated).arrayBuffer());
	} catch {
		return new Uint8Array();
	}
}

const SRGB_PRIMARIES = 1;
const UNSPECIFIED_PRIMARIES = 2;

function isWideColorBox(box: Bytes): boolean {
	const kind = fourCC(box, 0);
	if (kind === "prof" || kind === "rICC") return isWideProfile(box.subarray(4));
	const primaries = uint16BE(box, 4);
	return kind === "nclx" && primaries !== SRGB_PRIMARIES && primaries !== UNSPECIFIED_PRIMARIES;
}

// Where sRGB's red and green are, in the profile's space (XYZ under D50). Every other RGB space moves one of them.
const SRGB_COLORANTS = { rXYZ: [0.4361, 0.2225, 0.0139], gXYZ: [0.3851, 0.7169, 0.0971] };
const TOLERANCE = 0.02;
const TAG_TABLE = 128;

/** An RGB profile whose red or green isn't sRGB's. One that can't be read counts as such: the image is kept. */
function isWideProfile(profile: Bytes | undefined): boolean {
	if (!profile) return false;
	if (profile.length < TAG_TABLE + 4) return true;
	if (fourCC(profile, 16) === "GRAY") return false;
	return Object.entries(SRGB_COLORANTS).some(([tag, expected]) => {
		const colorant = profileColorant(profile, tag);
		return !colorant || colorant.some((value, index) => Math.abs(value - expected[index]) > TOLERANCE);
	});
}

function profileColorant(profile: Bytes, tag: string): number[] | null {
	const count = Math.min(uint32BE(profile, TAG_TABLE), (profile.length - TAG_TABLE - 4) / 12);
	for (let index = 0; index < count; index += 1) {
		const entry = TAG_TABLE + 4 + index * 12;
		if (fourCC(profile, entry) !== tag) continue;
		// `XYZ `, 4 reserved bytes and three signed 16.16 numbers.
		const values = uint32BE(profile, entry + 4) + 8;
		if (values + 12 > profile.length) return null;
		return [0, 4, 8].map((offset) => (uint32BE(profile, values + offset) | 0) / 65_536);
	}
	return null;
}

const ORIENTATION_TAG = 0x0112;

/** EXIF is a TIFF: its byte order, and a first directory of 12-byte entries. */
function isTurnedByExif(exif: Bytes | undefined): boolean {
	if (!exif) return false;
	const tiff = latin1(exif.subarray(0, 4)) === "Exif" ? exif.subarray(6) : exif;
	if (tiff.length < 14) return false;
	const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
	const isLittleEndian = latin1(tiff.subarray(0, 2)) === "II";
	const directory = view.getUint32(4, isLittleEndian);
	if (directory + 2 > tiff.length) return false;
	const count = view.getUint16(directory, isLittleEndian);
	for (let index = 0; index < count; index += 1) {
		const entry = directory + 2 + index * 12;
		if (entry + 12 > tiff.length) return false;
		if (view.getUint16(entry, isLittleEndian) !== ORIENTATION_TAG) continue;
		return view.getUint16(entry + 8, isLittleEndian) > 1;
	}
	return false;
}
