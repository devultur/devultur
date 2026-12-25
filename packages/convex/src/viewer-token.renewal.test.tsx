// @vitest-environment jsdom

import { StrictMode } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Short-lived tokens for one file, as an app that takes access back issues them: renewed every minute, while the file
// shown changes. A mocked `useAction` gives a new function on every render, unlike Convex's.

interface Call {
	action: string;
	file: unknown;
	resolve: (token: string) => Promise<void>;
	reject: () => Promise<void>;
}

const { calls } = vi.hoisted(() => ({ calls: [] as Call[] }));
vi.mock("convex/react", () => ({
	useAction: (action: string) => (args: { file?: string }) =>
		new Promise((resolve, reject) => {
			calls.push({
				action,
				file: args.file,
				resolve: (token) => act(async () => resolve({ token, expiresIn: 300 })),
				reject: () => act(async () => reject(new Error("The share was taken back"))),
			});
		}),
	useMutation: () => vi.fn(),
	useQuery: () => undefined,
	useConvex: () => ({}),
}));

const { DevulturViewerProvider, useDevultur } = await import("./react");

const MINUTE = 60_000;
const minutes = (count: number) => act(() => vi.advanceTimersByTimeAsync(count * MINUTE));

let latest: ReturnType<typeof useDevultur>;
/** What every render under the provider saw, the ones between a change and its effects included. */
let seen: Array<{ file: string; token: string | null }>;

function Probe({ file }: { file: string }) {
	latest = useDevultur();
	seen.push({ file, token: latest.token });
	return null;
}

interface PageProps {
	file: string;
	action?: string;
	lazyToken?: boolean;
	isStrict?: boolean;
}

function Page({ file, action = "shares:issue", lazyToken, isStrict }: PageProps) {
	const page = (
		<DevulturViewerProvider
			baseUrl="https://media.example"
			issueViewerToken={action as never}
			tokenArgs={{ file }}
			lazyToken={lazyToken}
		>
			<Probe file={file} />
		</DevulturViewerProvider>
	);
	return isStrict ? <StrictMode>{page}</StrictMode> : page;
}

function show(props: PageProps) {
	const view = render(<Page {...props} />);
	return { show: (next: Partial<PageProps>) => view.rerender(<Page {...props} {...next} />), unmount: view.unmount };
}

const lastCall = () => calls[calls.length - 1] as Call;
const filesAsked = () => calls.map(({ file }) => file);

beforeEach(() => {
	vi.useFakeTimers();
	seen = [];
	calls.length = 0;
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe.each([
	["", {}],
	[" in StrictMode", { isStrict: true }],
])("a file, another one, and back%s", (_mode, mode) => {
	/** Shows A with its token, then B. */
	async function showAThenB() {
		const page = show({ file: "a", ...mode });
		await lastCall().resolve("a-1");
		expect(latest.token).toBe("a-1");
		page.show({ file: "b" });
		expect(filesAsked()).toEqual(["a", "b"]);
		return page;
	}

	/** Back at A: a new token, and one renewal a minute from then on. */
	async function expectFreshA(page: { show: (next: Partial<PageProps>) => void }) {
		const before = calls.length;
		page.show({ file: "a" });
		expect(latest.token).toBeNull();
		expect(latest.tokenStatus).toBe("loading");
		expect(filesAsked().slice(before)).toEqual(["a"]);
		await lastCall().resolve("a-2");
		expect(latest.token).toBe("a-2");
		for (const token of ["a-3", "a-4", "a-5"]) {
			const asked = calls.length;
			await minutes(1);
			expect(filesAsked().slice(asked)).toEqual(["a"]);
			await lastCall().resolve(token);
			expect(latest.token).toBe(token);
		}
	}

	it("issues A again, and keeps renewing it, when B was refused past A's renewal", async () => {
		const page = await showAThenB();
		await lastCall().reject();
		expect(latest.tokenStatus).toBe("error");
		await minutes(3);
		expect(filesAsked()).toEqual(["a", "b"]);
		await expectFreshA(page);
	});

	it("issues A again, and keeps renewing it, when B worked", async () => {
		const page = await showAThenB();
		await lastCall().resolve("b-1");
		await minutes(1);
		expect(filesAsked()).toEqual(["a", "b", "b"]);
		await lastCall().resolve("b-2");
		await expectFreshA(page);
	});

	it("never shows one file's token to a render of the other", async () => {
		const page = await showAThenB();
		await lastCall().resolve("b-1");
		page.show({ file: "a" });
		await lastCall().resolve("a-2");
		const tokensOf = (file: string) => new Set(seen.filter((entry) => entry.file === file).map(({ token }) => token));
		expect(tokensOf("b")).toEqual(new Set([null, "b-1"]));
		// Back at A, its first token isn't shown again either.
		const back = seen.slice(seen.map(({ file }) => file).lastIndexOf("b") + 1);
		expect(new Set(back.map(({ token }) => token))).toEqual(new Set([null, "a-2"]));
	});
});

describe("what outlives a change of file", () => {
	it("ignores the answer to A's renewal that comes once A is back", async () => {
		const page = show({ file: "a" });
		await lastCall().resolve("a-1");
		await minutes(1);
		const renewal = lastCall();
		page.show({ file: "b" });
		page.show({ file: "a" });
		await lastCall().resolve("a-2");
		await renewal.resolve("a-late");
		expect(latest.token).toBe("a-2");
	});

	it("issues nothing for a reissue or a retry kept from A, and leaves B's failure as it is", async () => {
		const page = show({ file: "a" });
		await lastCall().resolve("a-1");
		const { reissueToken, retryToken } = latest;
		page.show({ file: "b" });
		await lastCall().reject();
		await act(async () => {
			await expect(reissueToken()).resolves.toBeNull();
			await expect(retryToken()).resolves.toBeNull();
		});
		expect(filesAsked()).toEqual(["a", "b"]);
		expect(latest.tokenStatus).toBe("error");
	});

	it("drops the token of another action, and renews with the new one", async () => {
		const page = show({ file: "a", action: "shares:issue" });
		await lastCall().resolve("shared");
		page.show({ action: "admin:issue" });
		expect(latest.token).toBeNull();
		await lastCall().resolve("admin");
		await minutes(1);
		expect(calls.map(({ action }) => action)).toEqual(["shares:issue", "admin:issue", "admin:issue"]);
	});

	it("with lazyToken, asks for nothing until the first request, then follows the file", async () => {
		const page = show({ file: "a", lazyToken: true });
		page.show({ file: "b" });
		page.show({ file: "a" });
		await minutes(3);
		expect(calls).toEqual([]);
		expect(latest.tokenStatus).toBe("idle");

		act(() => latest.requestToken());
		await lastCall().resolve("a-1");
		page.show({ file: "b" });
		await lastCall().reject();
		await minutes(3);
		page.show({ file: "a" });
		expect(latest.token).toBeNull();
		await lastCall().resolve("a-2");
		await minutes(1);
		expect(filesAsked()).toEqual(["a", "b", "a", "a"]);
	});
});

describe("a renewal", () => {
	it("isn't tried again after it fails, and the token held stays", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const page = show({ file: "a" });
		await lastCall().resolve("a-1");
		await minutes(1);
		await lastCall().reject();
		page.show({ file: "a" });
		await minutes(3);
		expect(warn).toHaveBeenCalledTimes(1);
		expect(calls).toHaveLength(2);
		expect(latest.token).toBe("a-1");
	});

	it("stops with the provider", async () => {
		const page = show({ file: "a" });
		await lastCall().resolve("a-1");
		page.unmount();
		await minutes(10);
		expect(calls).toHaveLength(1);
	});
});
