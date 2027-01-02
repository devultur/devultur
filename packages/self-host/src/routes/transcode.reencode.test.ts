// A video that is converted again, through the Worker's routes: the files and keys that are left, encrypted or not.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MemoryBucket } from "../exports-test-harness";
import { lockedFixture, RAW_KEY } from "../object-lock/worker-fixture";
import type { ContainerLaunchRequest } from "../transcode/cloudflare";
import { JOB_TICKET_HEADER } from "../transcode/job-ticket";

const HLS = "private/video/vid1/hls/";
const SECURITY = JSON.stringify({ encrypt: true, bindSession: true });

/** R2 only lists the metadata of who asks for it. */
function listingLikeR2(bucket: MemoryBucket) {
	const list = bucket.list;
	bucket.list = async (options: Parameters<typeof list>[0] & { include?: string[] }) => {
		const listing = await list(options);
		if (options.include?.includes("customMetadata")) return listing;
		return { ...listing, objects: listing.objects.map((object) => ({ ...object, customMetadata: {} })) };
	};
}

function setup(runner = "cloudflare") {
	const fixture = lockedFixture();
	const { mediaBucket, keysBucket } = fixture;
	const env: Record<string, unknown> = fixture.env;
	// Encrypted by its own policy, and not locked.
	mediaBucket.objects.set(RAW_KEY, {
		bytes: new Uint8Array(4),
		httpMetadata: {},
		customMetadata: { security: SECURITY },
	});
	listingLikeR2(mediaBucket);
	listingLikeR2(keysBucket);
	const launches: Record<string, string>[] = [];
	const launch = async ({ env: runnerEnv }: ContainerLaunchRequest) => {
		launches.push(runnerEnv);
		return { alreadyRunning: false };
	};
	const container = { idFromName: (name: string) => name, get: () => ({ launch, cancel: async () => {} }) };
	Object.assign(env, { TRANSCODE_RUNNER: "cloudflare", TRANSCODE_CONTAINER: container });

	/** A launch, with what its script uploads. */
	const convert = async ({ isPublished = true } = {}) => {
		const response = await fixture.send("/v1/transcode", { method: "POST", body: JSON.stringify({ key: RAW_KEY }) });
		expect(response.status).toBe(200);
		const { RUN_NAME: run, KEY_ID: keyId, JOB_TICKET: ticket } = launches.at(-1) as Record<string, string>;
		const files = { segment: `${HLS}720p_${run}_000.ts`, rung: `${HLS}720p_${run}.m3u8` };
		await mediaBucket.put(files.segment, "segment");
		await mediaBucket.put(files.rung, `#EXT-X-KEY:URI="${keyId}.key"\n720p_${run}_000.ts\n`);
		if (isPublished) await mediaBucket.put(`${HLS}playlist.m3u8`, `#EXTM3U\n720p_${run}.m3u8\n`);
		const report = async (event: string) => {
			env.TRANSCODE_RUNNER = runner;
			const body = JSON.stringify({ event, videoId: "vid1", duration: 10 });
			const headers = { [JOB_TICKET_HEADER]: ticket ?? "" };
			expect((await fixture.send("/v1/webhooks/transcode", { method: "POST", body, headers })).status).toBe(200);
			await fixture.settle();
			env.TRANSCODE_RUNNER = "cloudflare";
		};
		const key = `${HLS}${keyId}`;
		const left = () => [
			mediaBucket.objects.has(files.segment),
			mediaBucket.objects.has(files.rung),
			keysBucket.objects.has(key),
		];
		return { report, left, key };
	};
	return { keysBucket, convert };
}

const WHOLE = [true, true, true];
const GONE = [false, false, false];

beforeEach(() => {
	vi.spyOn(console, "log").mockImplementation(() => {});
	return () => vi.restoreAllMocks();
});

describe("an encrypted video that is converted again", () => {
	it("keeps the files and the key of its last two runs", async () => {
		const { convert } = setup();
		const first = await convert();
		await first.report("transcode.complete");
		const second = await convert();
		await second.report("transcode.complete");
		expect([first.left(), second.left()]).toEqual([WHOLE, WHOLE]);
		const third = await convert();
		await third.report("transcode.complete");
		expect([first.left(), second.left(), third.left()]).toEqual([GONE, WHOLE, WHOLE]);
	});

	it("keeps the security of the original in its key", async () => {
		const { convert, keysBucket } = setup();
		const { key } = await convert();
		expect(keysBucket.objects.get(key)?.customMetadata.security).toBe(SECURITY);
	});

	it("loses the files of a run that failed", async () => {
		const { convert } = setup();
		const good = await convert();
		await good.report("transcode.complete");
		const failed = await convert({ isPublished: false });
		await failed.report("transcode.failed");
		expect([good.left(), failed.left()]).toEqual([WHOLE, GONE]);
	});

	it("keeps them on a runner where that run may go on in another machine", async () => {
		const { convert } = setup("http");
		const failed = await convert({ isPublished: false });
		await failed.report("transcode.failed");
		expect(failed.left()).toEqual(WHOLE);
	});
});
