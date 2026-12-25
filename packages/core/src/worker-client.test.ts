import { afterEach, describe, expect, it, vi } from "vitest";
import { createWorkerClient, DevulturApiError } from "./worker-client";

const BASE = "https://api.test";
const API_KEY = "sk_test";
const file = new File(["hi"], "clip.mp4", { type: "video/mp4" });

// Minimal Response: only what the client consumes (.ok/.status/.json/.text). We mock the `fetch`
// boundary, not the worker → pure tests with no bindings or Fly.
function jsonResponse(status: number, body: unknown): Response {
	return {
		ok: status >= 200 && status < 300,
		status,
		json: async () => body,
		text: async () => JSON.stringify(body),
	} as unknown as Response;
}

function nonJsonResponse(status: number, text: string): Response {
	return {
		ok: status >= 200 && status < 300,
		status,
		json: async () => {
			throw new SyntaxError("not json");
		},
		text: async () => text,
	} as unknown as Response;
}

const uploadPost = jsonResponse(200, { uploadUrl: "/v1/upload/put/abc", key: "video/x/raw/clip.mp4", id: "x" });

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("DevulturApiError", () => {
	it("is an Error that preserves status, code and limit", () => {
		const error = new DevulturApiError("too big", 413, "file_too_large", 104857600);
		expect(error).toBeInstanceOf(Error);
		expect(error.name).toBe("DevulturApiError");
		expect(error.status).toBe(413);
		expect(error.code).toBe("file_too_large");
		expect(error.limit).toBe(104857600);
	});
});

describe("createWorkerClient().uploadFile", () => {
	// The PUT is where the worker enforces limits; without checking response.ok a 413 was swallowed
	// as a successful upload.
	it("throws DevulturApiError when the PUT rejects with a 413 limit error", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async (_url: string, init?: RequestInit) =>
				init?.method === "POST"
					? uploadPost
					: jsonResponse(413, {
							error: "file exceeds configured maxSizeBytes",
							code: "file_too_large",
							limit: 104857600,
						}),
			),
		);

		await expect(createWorkerClient(API_KEY, BASE).uploadFile(file)).rejects.toMatchObject({
			name: "DevulturApiError",
			status: 413,
			code: "file_too_large",
			limit: 104857600,
		});
	});

	it("returns the result when the PUT succeeds", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async (_url: string, init?: RequestInit) => (init?.method === "POST" ? uploadPost : jsonResponse(200, {}))),
		);

		const result = await createWorkerClient(API_KEY, BASE).uploadFile(file);
		expect(result).toMatchObject({ key: "video/x/raw/clip.mp4", id: "x", size: file.size });
	});

	it("says what was stored of an image that was optimized", async () => {
		const stored = { key: "k", size: 9, contentType: "image/webp", optimized: true };
		const requests: RequestInit[] = [];
		vi.stubGlobal(
			"fetch",
			vi.fn(async (_url: string, init: RequestInit) => {
				requests.push(init);
				return init.method === "POST" ? uploadPost : jsonResponse(200, stored);
			}),
		);
		const optimize = { format: "webp", maxWidth: 512 } as const;

		const result = await createWorkerClient(API_KEY, BASE).uploadFile(file, { optimize });
		expect(JSON.parse(String(requests[0]?.body))).toMatchObject({ optimize });
		expect(result).toMatchObject({ size: 9, contentType: "image/webp", optimized: true });
	});

	it("throws DevulturApiError from the initial POST when the API rejects", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => jsonResponse(401, { error: "invalid api key", code: "unauthorized" })),
		);

		await expect(createWorkerClient(API_KEY, BASE).uploadFile(file)).rejects.toMatchObject({
			name: "DevulturApiError",
			status: 401,
			message: "invalid api key",
			code: "unauthorized",
		});
	});

	it("falls back to a generic message when the error body isn't JSON", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => nonJsonResponse(500, "<html>gateway</html>")),
		);

		const error = (await createWorkerClient(API_KEY, BASE)
			.uploadFile(file)
			.catch((thrown) => thrown)) as DevulturApiError;
		expect(error).toBeInstanceOf(DevulturApiError);
		expect(error.status).toBe(500);
		expect(error.message).toBe("API error: 500");
		expect(error.code).toBeUndefined();
		expect(error.limit).toBeUndefined();
	});
});

describe("upload kinds with older workers", () => {
	it.each([
		"audio/mpeg",
		"audio/wav",
		"text/plain",
		"text/csv",
		"Text/Plain; charset=UTF-8",
	])("sends a file hint for %s on both upload paths", async (contentType) => {
		const intents: unknown[] = [];
		vi.stubGlobal(
			"fetch",
			vi.fn(async (_url: string, init: RequestInit) => {
				if (init.method === "POST") {
					intents.push(JSON.parse(String(init.body)));
					return uploadPost;
				}
				return jsonResponse(200, {});
			}),
		);
		const client = createWorkerClient(API_KEY, BASE);
		await client.createUploadUrl({ filename: "test", contentType });
		const input = new File(["test"], "test", { type: contentType });
		await client.uploadFile(input);
		expect(intents).toEqual([
			{ filename: "test", contentType, mediaType: "file" },
			{ filename: "test", contentType: input.type, mediaType: "file" },
		]);
	});
	it.each([
		"video/mp4",
		"image/png",
		"application/pdf",
		"model/gltf+json",
	])("leaves %s requests unchanged", async (contentType) => {
		const send = vi.fn(async (_url: string, _init: RequestInit) => uploadPost);
		vi.stubGlobal("fetch", send);
		await createWorkerClient(API_KEY, BASE).createUploadUrl({ filename: "test", contentType });
		expect(JSON.parse(String(send.mock.calls[0][1].body))).toEqual({ filename: "test", contentType });
	});
});

describe("requireEncryption in browser uploads", () => {
	const options = { filename: "clip.mp4", contentType: "video/mp4", requireEncryption: true };
	const answer = (encrypted?: boolean) =>
		vi.fn(async (_url: string, init?: RequestInit) =>
			init?.method === "POST"
				? jsonResponse(200, { uploadUrl: "/v1/upload/put/abc", key: "video/x/raw/clip.mp4", id: "x", encrypted })
				: jsonResponse(200, { key: "video/x/raw/clip.mp4", size: 2 }),
		);

	it("reaches the Worker, and goes on when it confirms", async () => {
		const fetchMock = answer(true);
		vi.stubGlobal("fetch", fetchMock);
		const client = createWorkerClient(API_KEY, BASE);
		await client.createUploadUrl(options);
		await client.uploadFile(file, { requireEncryption: true });
		const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
		expect(posts.map(([, init]) => JSON.parse(String(init?.body)).requireEncryption)).toEqual([true, true]);
	});

	it("gives no URL, and sends no bytes, when the Worker doesn't confirm", async () => {
		const fetchMock = answer();
		vi.stubGlobal("fetch", fetchMock);
		const client = createWorkerClient(API_KEY, BASE);
		const refusal = { status: 412, code: "encryption_required" };
		await expect(client.createUploadUrl(options)).rejects.toMatchObject(refusal);
		await expect(client.uploadFile(file, { requireEncryption: true })).rejects.toMatchObject(refusal);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});
});

describe("issueToken for one media", () => {
	const KEY = "private/video/v1/raw/clip.mp4";
	const issued = { token: "t", expiresIn: 300, expiresAt: 1 };
	const answer = (status: number, body: unknown) => {
		const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => jsonResponse(status, body));
		vi.stubGlobal("fetch", fetchMock);
		return fetchMock;
	};
	const client = createWorkerClient(API_KEY, BASE);

	it("sends the key with the other options, and returns the token once the Worker repeats it", async () => {
		const fetchMock = answer(200, { ...issued, key: KEY });
		const options = { key: KEY, expiresIn: 300, sessionSecret: "s", scopes: ["media:read"] };
		await expect(client.issueToken("u1", options)).resolves.toEqual({ ...issued, key: KEY });
		expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ userId: "u1", ...options });
	});

	it.each([
		["doesn't repeat the key", KEY, issued],
		["repeats another one", KEY, { ...issued, key: "private/video/v2/raw/clip.mp4" }],
		["ignores an empty key", "", issued],
	])("throws, without the token, when the Worker %s", async (_label, key, body) => {
		answer(200, body);
		const error = (await client.issueToken("u1", { key }).catch((thrown) => thrown)) as DevulturApiError;
		expect(error).toBeInstanceOf(DevulturApiError);
		expect(error).toMatchObject({ status: 412, code: "token_key_unsupported" });
		expect(error.message).toMatch(/update @devultur\/self-host to 1\.15 or later/);
	});

	it("keeps working with any Worker when no key is asked for", async () => {
		const fetchMock = answer(200, issued);
		await expect(client.issueToken("u1")).resolves.toEqual(issued);
		expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ userId: "u1" });
	});

	it("passes on the Worker's refusal", async () => {
		answer(403, { error: "outside", code: "prefix_escalation" });
		await expect(client.issueToken("u1", { key: KEY })).rejects.toMatchObject({
			status: 403,
			code: "prefix_escalation",
		});
	});
});
