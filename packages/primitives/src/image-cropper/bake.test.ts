// @vitest-environment jsdom
// The bake around ui-sdk's `cropImage`: the image it decodes, the size it asks for and the file it names. Drawing and
// encoding are the browser's, checked in a browser.
import { cropImage } from "@ui-sdk/core/image";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bakeCroppedImage } from "./bake";

vi.mock("@ui-sdk/core/image", () => ({ cropImage: vi.fn() }));

const written = (name: string, type: string) => new File(["baked"], name, { type });
const photo = new File(["jpeg"], "beach.photo.jpg", { type: "image/jpeg" });
const crop = { x: 10, y: 20, width: 4000, height: 2250, rotation: 90 as const, flipX: true, flipY: false };

let decodes: { source: unknown; options: unknown; bitmap: { close: ReturnType<typeof vi.fn> } }[];

beforeEach(() => {
	decodes = [];
	vi.stubGlobal(
		"createImageBitmap",
		vi.fn(async (source: unknown, options?: unknown) => {
			const bitmap = { close: vi.fn() };
			decodes.push({ source, options, bitmap });
			return bitmap;
		}),
	);
	vi.mocked(cropImage).mockResolvedValue(written("image.webp", "image/webp"));
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.mocked(cropImage).mockReset();
});

describe("bakeCroppedImage", () => {
	it("crops the image turned as its EXIF says, capped in width, and names the file after the source", async () => {
		const file = await bakeCroppedImage(photo, crop, { maxWidth: 2048, quality: 0.9, shape: "circle" });

		expect(decodes).toHaveLength(1);
		expect(decodes[0]).toMatchObject({ source: photo, options: { imageOrientation: "from-image" } });
		expect(cropImage).toHaveBeenCalledWith(decodes[0]?.bitmap, crop, {
			type: "image/webp",
			quality: 0.9,
			width: 2048,
			height: 1152,
			shape: "circle",
		});
		expect([file.name, file.type]).toEqual(["beach.photo.webp", "image/webp"]);
		expect(decodes[0]?.bitmap.close).toHaveBeenCalled();
	});

	it("names the file for what the browser wrote, like PNG where it can't write WebP", async () => {
		vi.mocked(cropImage).mockResolvedValue(written("image.png", "image/png"));
		const file = await bakeCroppedImage(photo, { x: 0, y: 0, width: 300, height: 300 });

		expect([file.name, file.type]).toEqual(["beach.photo.png", "image/png"]);
		expect(cropImage).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
			type: "image/webp",
			quality: 0.82,
			width: 300,
			height: 300,
			shape: undefined,
		});
	});

	it("decodes with the engine's own orientation where it doesn't know the option", async () => {
		vi.stubGlobal(
			"createImageBitmap",
			vi.fn(async (_source: unknown, options?: unknown) => {
				if (options) throw new TypeError("The provided value 'from-image' is not a valid enum value.");
				return { close: vi.fn() };
			}),
		);
		await bakeCroppedImage(photo, { x: 0, y: 0, width: 300, height: 300 });

		expect(createImageBitmap).toHaveBeenLastCalledWith(photo);
		expect(cropImage).toHaveBeenCalled();
	});

	it("reads a URL as cropImage does, and names it image", async () => {
		const file = await bakeCroppedImage("https://cdn.example.com/a.jpg", { x: 0, y: 0, width: 300, height: 200 });

		expect(decodes).toHaveLength(0);
		expect(cropImage).toHaveBeenCalledWith("https://cdn.example.com/a.jpg", expect.anything(), expect.anything());
		expect(file.name).toBe("image.webp");
	});

	it("turns down an empty crop before decoding anything", async () => {
		await expect(bakeCroppedImage(photo, { x: 0, y: 0, width: 0, height: 10 })).rejects.toThrow("Invalid crop region");
		expect(decodes).toHaveLength(0);
	});
});
