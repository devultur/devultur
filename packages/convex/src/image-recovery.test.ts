import { afterEach, describe, expect, it, vi } from "vitest";
import { isSessionMismatch, replaceToken } from "./image-recovery";

const jsonResponse = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("isSessionMismatch", () => {
	it("true solo para un 401 con code session_mismatch", async () => {
		expect(await isSessionMismatch(jsonResponse(401, { code: "session_mismatch" }))).toBe(true);
	});

	it("false para otro code, body no-JSON, o sin code", async () => {
		expect(await isSessionMismatch(jsonResponse(401, { code: "unauthorized" }))).toBe(false);
		expect(await isSessionMismatch(jsonResponse(401, { error: "nope" }))).toBe(false);
		expect(await isSessionMismatch(new Response("not json", { status: 401 }))).toBe(false);
	});
});

describe("replaceToken", () => {
	afterEach(() => vi.restoreAllMocks());

	const sourceOf = (...tokens: Array<string | null>) => {
		const next = async () => tokens.shift() ?? null;
		return { reissueToken: vi.fn(next), retryToken: vi.fn(next) };
	};
	const expired = (token: string) => ({ token, isMismatch: false });

	it("asks once for the files refused one after another with the same token", async () => {
		const source = sourceOf("second", "third");
		await expect(replaceToken(expired("first"), source)).resolves.toBe("second");
		await expect(replaceToken(expired("first"), source)).resolves.toBe("second");
		await expect(replaceToken({ token: "first", isMismatch: true }, source)).resolves.toBe("second");
		expect(source.retryToken).toHaveBeenCalledOnce();
		expect(source.reissueToken).not.toHaveBeenCalled();
	});

	it("asks again for the new one once it had time to expire, and not before", async () => {
		const now = vi.spyOn(Date, "now").mockReturnValue(0);
		const source = sourceOf("second", "third");
		await replaceToken(expired("first"), source);

		now.mockReturnValue(9_999);
		await expect(replaceToken(expired("second"), source)).resolves.toBeNull();
		await expect(replaceToken({ token: "second", isMismatch: true }, source)).resolves.toBeNull();
		expect(source.retryToken).toHaveBeenCalledOnce();
		expect(source.reissueToken).not.toHaveBeenCalled();

		now.mockReturnValue(10_000);
		await expect(replaceToken(expired("second"), source)).resolves.toBe("third");
	});

	it("asks again when the computer's clock was set back since", async () => {
		const now = vi.spyOn(Date, "now").mockReturnValue(3_600_000);
		const source = sourceOf("second", "third");
		await replaceToken(expired("first"), source);

		now.mockReturnValue(0);
		await expect(replaceToken(expired("second"), source)).resolves.toBe("third");
	});

	it.each([
		["none comes", null],
		["the same one comes back", "first"],
	])("asks again when %s", async (_answer, answer) => {
		const source = sourceOf(answer, "second");
		await expect(replaceToken(expired("first"), source)).resolves.toBe(answer);
		await expect(replaceToken(expired("first"), source)).resolves.toBe("second");
	});

	it("never gives one provider's token to another", async () => {
		await replaceToken(expired("first"), sourceOf("theirs"));
		await expect(replaceToken(expired("first"), sourceOf("ours"))).resolves.toBe("ours");
	});
});
