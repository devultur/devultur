import { describe, expect, it } from "vitest";
import { mediaResource, narrowerResource, resourceCovers, resourcePath } from "./resource-claim";

describe("mediaResource", () => {
	it.each([
		["private/video/v1/raw/clip.mp4", "video/v1/"],
		["private/video/v1/hls/playlist.m3u8", "video/v1/"],
		["private/image/i1/photo.jpg", "image/i1/"],
		["private/file/f1/doc.pdf", "file/f1/"],
		["private/asset/a.zip", "asset/a.zip$"],
		["private/asset/video/v1/a.mp4", "asset/video/v1/a.mp4$"],
		// Not a kind the Worker generates: only that file, never its neighbours.
		["private/legacy/x/a.png", "legacy/x/a.png$"],
	])("binds %s to %s", (key, resource) => {
		expect(mediaResource(key)).toBe(resource);
	});

	it.each([
		"",
		"image/i1/photo.jpg",
		"public/image/i1/photo.jpg",
		"public/asset/a.zip",
		"private/",
		"private/video",
		"private/video/",
		"private/video/v1",
		"private/video/v1/",
		"private/asset/exports/",
		"private/video/../image/i1/a.png",
		"private/image/i1/..",
		"private//image/i1/a.png",
		"private/asset/a.zip$",
		"private/asset/%2e%2e/a.zip",
		undefined,
		null,
		7,
		["private/image/i1/a.png"],
	])("refuses %j", (key) => {
		expect(mediaResource(key)).toBeNull();
	});
});

describe("resourceCovers", () => {
	it("opens what is under a folder, by whole segments", () => {
		expect(resourceCovers("video/v1/", "video/v1/hls/playlist.m3u8")).toBe(true);
		expect(resourceCovers("video/v1/", "video/v10/hls/playlist.m3u8")).toBe(false);
	});

	it("opens only the exact path when it ends in $", () => {
		expect(resourceCovers("asset/a.zip$", "asset/a.zip")).toBe(true);
		for (const neighbour of ["asset/a.zip.bak", "asset/a.zip/b", "asset/a.zi", "asset/", ""]) {
			expect(resourceCovers("asset/a.zip$", neighbour)).toBe(false);
		}
	});

	it("reads the path without the mark", () => {
		expect(resourcePath("asset/a.zip$")).toBe("asset/a.zip");
		expect(resourcePath("video/v1/")).toBe("video/v1/");
	});
});

describe("narrowerResource", () => {
	it.each([
		["no claim", "video/v1/", undefined, "video/v1/"],
		["a wider claim", "video/v1/", "video/", "video/v1/"],
		["an equal claim", "video/v1/", "video/v1/", "video/v1/"],
		["a narrower claim", "video/v1/", "video/v1/hls/", "video/v1/hls/"],
		["a narrower exact claim", "video/v1/", "video/v1/raw/a.mp4$", "video/v1/raw/a.mp4$"],
		["a folder around an exact file", "asset/a.zip$", "asset/", "asset/a.zip$"],
		["the same path as a prefix, which is wider", "asset/a.zip$", "asset/a.zip", "asset/a.zip$"],
		["the same exact path", "asset/a.zip$", "asset/a.zip$", "asset/a.zip$"],
		["an exact claim on the folder, which opens nothing", "video/v1/", "video/v1/$", "video/v1/$"],
		["an exact claim on nothing", "video/v1/", "$", null],
		["an empty claim, which limits nothing", "video/v1/", "", "video/v1/"],
		["another id", "video/v1/", "video/v2/", null],
		["another id with the same start", "video/v1/", "video/v10/", null],
		["another exact file", "asset/a.zip$", "asset/a.zip.bak$", null],
		["a longer prefix than the exact file", "asset/a.zip$", "asset/a.zip.bak", null],
		["a claim that isn't a string", "video/v1/", ["video/v1/"], null],
		["a null claim", "video/v1/", null, null],
	])("with %s", (_label, requested, claimed, signed) => {
		expect(narrowerResource(requested, claimed)).toBe(signed);
	});
});
