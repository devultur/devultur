// @vitest-environment jsdom
// The bake around ui-sdk's `cropImage`: the size, format and shape it asks for, the source it hands over, and an SVG
// read as an `<img>`. Decoding (EXIF orientation included), drawing and encoding are the browser's, checked in a
// browser.
import { cropImage } from "@ui-sdk/core/image";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bakeCroppedImage } from "./bake";

vi.mock("@ui-sdk/core/image", () => ({ cropImage: vi.fn() }));

const written = (name: string, type: string) => new File(["baked"], name, { type });
const photo = new File(["jpeg"], "beach.photo.jpg", { type: "image/jpeg" });
const crop = { x: 10, y: 20, width: 4000, height: 2250, rotation: 90 as const, flipX: true, flipY: false };

beforeEach(() => {
	vi.mocked(cropImage).mockResolvedValue(written("beach.photo.webp", "image/webp"));
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.mocked(cropImage).mockReset();
});

describe("bakeCroppedImage", () => {
	it("hands the file to cropImage with the crop, capped in width at its ratio, and returns what it wrote", async () => {
		const file = await bakeCroppedImage(photo, crop, { maxWidth: 2048, quality: 0.9, shape: "circle" });

		expect(cropImage).toHaveBeenCalledWith(photo, crop, {
			type: "image/webp",
			quality: 0.9,
			width: 2048,
			height: 1152,
			shape: "circle",
		});
		expect([file.name, file.type]).toEqual(["beach.photo.webp", "image/webp"]);
	});

	it("writes WebP at 0.82, no wider than 2048 and never scaled up, unless told otherwise", async () => {
		await bakeCroppedImage(photo, { x: 0, y: 0, width: 300, height: 300 });
		await bakeCroppedImage(photo, { x: 0, y: 0, width: 300, height: 300 }, { outputFormat: "jpeg" });

		expect(vi.mocked(cropImage).mock.calls.map(([, , settings]) => settings)).toEqual([
			{ type: "image/webp", quality: 0.82, width: 300, height: 300, shape: undefined },
			{ type: "image/jpeg", quality: 0.82, width: 300, height: 300, shape: undefined },
		]);
	});

	it("hands a URL over as it is, for cropImage to read as an <img>", async () => {
		await bakeCroppedImage("https://cdn.example.com/a.jpg", { x: 0, y: 0, width: 300, height: 200 });

		expect(cropImage).toHaveBeenCalledWith("https://cdn.example.com/a.jpg", expect.anything(), expect.anything());
	});

	it.each([
		"image/svg+xml",
		"image/svg+xml;charset=utf-8",
		"IMAGE/SVG+XML",
	])("reads an SVG (%s) as an <img>, which no bitmap decodes, names it after the file, and lets its URL go", async (type) => {
		const createObjectURL = vi.fn(() => "blob:logo");
		const revokeObjectURL = vi.fn();
		vi.stubGlobal("URL", Object.assign(Object.create(URL), { createObjectURL, revokeObjectURL }));
		vi.mocked(cropImage).mockResolvedValue(written("image.png", "image/png"));
		const logo = new File(["<svg/>"], "logo.svg", { type });
		const file = await bakeCroppedImage(logo, { x: 0, y: 0, width: 300, height: 300 });

		expect(cropImage).toHaveBeenCalledWith("blob:logo", expect.anything(), expect.anything());
		expect(revokeObjectURL).toHaveBeenCalledWith("blob:logo");
		expect([file.name, file.type]).toEqual(["logo.png", "image/png"]);
	});

	it("turns down an empty crop before reading anything", async () => {
		await expect(bakeCroppedImage(photo, { x: 0, y: 0, width: 0, height: 10 })).rejects.toThrow("Invalid crop region");
		expect(cropImage).not.toHaveBeenCalled();
	});
});
