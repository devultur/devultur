import { afterEach, expect, it, vi } from "vitest";
import { setup, storedContentType } from "./upload-content-check-harness";

afterEach(() => vi.restoreAllMocks());

it.each([
	["audio/mpeg", "song.mp3", "ID3\x04\x00\x00\x00\x00\x00\x00"],
	["audio/wav", "tone.wav", "RIFF\x04\x00\x00\x00WAVE"],
	["text/plain", "note.txt", "A note"],
	["text/csv", "rows.csv", "id,name\n1,Ana"],
	["text/plain; charset=utf-8", "note.txt", "mañana"],
])("infers file for %s without a client hint and verifies the PUT", async (contentType, filename, data) => {
	const { postJson, put, objects } = setup({ contentSniffing: "reject" });
	const intent = await postJson("/v1/upload", { contentType, filename, visibility: "private" });
	expect(intent.status).toBe(200);
	const { key, kind, uploadUrl } = (await intent.json()) as { key: string; kind: string; uploadUrl: string };
	expect(kind).toBe("file");
	expect(key).toMatch(/^private\/file\//);
	expect((await put(uploadUrl, contentType, new TextEncoder().encode(data))).status).toBe(200);
	expect(storedContentType(objects.get(key))).toBe(contentType);
});

it.each(["audio/mpeg", "text/csv"])("applies file restrictions to %s", async (contentType) => {
	const { postJson } = setup({ fileAccept: ["application/pdf"] });
	const body = { contentType, filename: "sample" };
	for (const mediaType of [undefined, "file"]) {
		const denied = await postJson("/v1/upload", { ...body, mediaType });
		expect(denied.status).toBe(415);
		expect(await denied.json()).toMatchObject({ code: "content_type_not_allowed" });
	}
	const inconsistent = await postJson("/v1/upload", { ...body, mediaType: "image" });
	expect(inconsistent.status).toBe(400);
	expect(await inconsistent.json()).toMatchObject({ code: "media_type_mismatch" });
});
it.each(["model/gltf+json", "audio/", "text/"])("does not infer a file for %s", async (contentType) => {
	const response = await setup().postJson("/v1/upload", { contentType, filename: "sample" });
	expect(response.status).toBe(400);
	expect(await response.json()).toMatchObject({ code: "unsupported_content_type" });
});
