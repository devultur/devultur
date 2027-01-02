// The files of each job of a video, through random histories of jobs that complete, fail, overlap, leave no HLS and report
// twice: the published playlist always has all its files, and nothing else stays forever.
import { afterEach, describe, expect, it, vi } from "vitest";
import { markTranscodeCompleted } from "../object-lock/transcode-marker";
import type { WorkerEnv } from "../types";
import { JOB_TICKET_TTL_SECONDS } from "./job-ticket";
import { deleteSupersededFiles, KEY_RUN_METADATA, runNameOf, runOfFile } from "./run-files";

const HOUR = 60 * 60 * 1000;
const RUN = "a1b2c3d4e5f6";

interface Stored {
	body: string;
	uploaded: Date;
	customMetadata?: Record<string, string>;
}

/** Lists two objects at a time, like R2 does with a long video. */
function memoryBucket() {
	const objects = new Map<string, Stored>();
	return {
		objects,
		put: async (key: string, body: string, options?: { customMetadata?: Record<string, string> }) => {
			objects.set(key, { body, uploaded: new Date(), customMetadata: options?.customMetadata });
		},
		get: async (key: string) => {
			const stored = objects.get(key);
			return stored ? { ...stored, text: async () => stored.body } : null;
		},
		head: async (key: string) => objects.get(key) ?? null,
		delete: async (keys: string | string[]) => {
			for (const key of [keys].flat()) objects.delete(key);
		},
		list: async ({ prefix, cursor = "" }: { prefix: string; cursor?: string }) => {
			const keys = [...objects.keys()].filter((key) => key.startsWith(prefix) && key > cursor).sort();
			const page = keys.slice(0, 2);
			return {
				objects: page.map((key) => ({ key, ...objects.get(key) })),
				truncated: keys.length > page.length,
				cursor: page.at(-1),
			};
		},
	};
}

interface Job {
	runId: string;
	run: string;
	launchedAt: number;
	hasHls: boolean;
}

function video(visibility = "private") {
	const media = memoryBucket();
	const keys = memoryBucket();
	const env = { MEDIA_BUCKET: media, KEYS_BUCKET: keys } as unknown as WorkerEnv;
	const location = { root: "acme/", folder: `${visibility}/video/v1` };
	const hls = `${location.root}${location.folder}/hls/`;
	const runsOf = (bucket: typeof media) =>
		new Set([...bucket.objects.keys()].map(runOfFile).filter((run) => run !== undefined));

	const launch = async (runId: string, { hasHls = true } = {}): Promise<Job> => {
		const run = runNameOf(runId);
		await keys.put(`${hls}key-${runId}`, "key", { customMetadata: { [KEY_RUN_METADATA]: run } });
		return { runId, run, launchedAt: Date.now(), hasHls };
	};
	const upload = async ({ run, hasHls }: Job) => {
		if (!hasHls) return;
		const suffix = run && `_${run}`;
		for (const segment of ["000", "001"]) await media.put(`${hls}360p${suffix}_${segment}.ts`, "segment");
		await media.put(`${hls}360p${suffix}.m3u8`, `360p${suffix}_000.ts\n360p${suffix}_001.ts\n`);
	};
	const publish = async ({ run, hasHls }: Job) => {
		if (hasHls) await media.put(`${hls}playlist.m3u8`, `#EXTM3U\n360p${run && `_${run}`}.m3u8\n`);
	};
	const report = async ({ run, launchedAt }: Job) => {
		const completed = await markTranscodeCompleted(env, "v1", location, run);
		if (completed) await deleteSupersededFiles(env, { ...completed, launchedAt });
	};
	const complete = async (job: Job) => {
		await upload(job);
		await publish(job);
		await report(job);
	};
	/** The files that whoever opens the video now asks for and aren't there. */
	const missing = () => {
		const linesOf = (name: string) =>
			(media.objects.get(`${hls}${name}`)?.body ?? "").split("\n").filter((line) => /\.(ts|m3u8)$/.test(line));
		const rungs = linesOf("playlist.m3u8");
		return [...rungs, ...rungs.flatMap(linesOf)].filter((name) => !media.objects.has(`${hls}${name}`));
	};
	const keyOf = ({ runId }: Job) => keys.objects.has(`${hls}key-${runId}`);
	return { media, keys, hls, launch, upload, publish, report, complete, missing, keyOf, runs: () => runsOf(media) };
}

const runId = (position: number) => `${String(position).padStart(8, "0")}-aaaa-4bbb-8ccc-dddddddddddd`;

afterEach(() => vi.useRealTimers());

describe("runOfFile", () => {
	it.each([
		[`acme/private/video/v1/hls/720p_${RUN}_000.ts`, RUN],
		[`acme/private/video/v1/hls/720p_${RUN}_12345.ts`, RUN],
		[`acme/private/video/v1/hls/4k_${RUN}.m3u8`, RUN],
		["acme/private/video/v1/hls/720p_000.ts", ""],
		["acme/private/video/v1/hls/720p.m3u8", ""],
		["acme/private/video/v1/hls/playlist.m3u8", undefined],
		["acme/private/video/v1/hls/note.txt", undefined],
		["acme/private/video/v1/mp4/main-720p.mp4", undefined],
	])("%s → %s", (key, run) => expect(runOfFile(key)).toBe(run));
});

describe("the files of earlier jobs", () => {
	it("stay for the one before the last, and go with the next one, keys included", async () => {
		const { launch, complete, runs, keyOf } = video();
		const jobs = [];
		for (const position of [1, 2, 3]) {
			const job = await launch(runId(position));
			await complete(job);
			jobs.push(job);
		}
		const [first, second, third] = jobs as [Job, Job, Job];
		expect(runs()).toEqual(new Set([second.run, third.run]));
		expect([first, second, third].map(keyOf)).toEqual([false, true, true]);
	});

	it("stay when the last one reports again", async () => {
		const { launch, complete, report, runs } = video();
		const jobs = [await launch(runId(1)), await launch(runId(2))] as [Job, Job];
		for (const job of jobs) await complete(job);
		await report(jobs[1]);
		expect(runs()).toEqual(new Set(jobs.map(({ run }) => run)));
	});

	it.each([
		["private", []],
		["public", [""]],
	])("from before they had a name go too, unless a browser may still name them (%s)", async (visibility, left) => {
		const { launch, upload, publish, complete, runs } = video(visibility);
		const unnamed = { runId: "old", run: "", launchedAt: Date.now(), hasHls: true };
		await upload(unnamed);
		await publish(unnamed);
		const jobs = [await launch(runId(1)), await launch(runId(2))] as [Job, Job];
		await complete(jobs[0]);
		expect(runs()).toEqual(new Set(["", jobs[0].run]));
		await complete(jobs[1]);
		expect(runs()).toEqual(new Set([...left, ...jobs.map(({ run }) => run)]));
	});

	it("stay while the video is retained", async () => {
		const { media, launch, complete, runs } = video();
		await media.put("acme/private/video/v1/raw/clip.mp4", "raw", { customMetadata: { lock: '{"hold":true}' } });
		const jobs = [];
		for (const position of [1, 2, 3]) {
			const job = await launch(runId(position));
			await complete(job);
			jobs.push(job);
		}
		expect(runs()).toEqual(new Set(jobs.map(({ run }) => run)));
	});
});

/** mulberry32: the same seed, the same history. */
function randomOf(seed: number) {
	let state = seed;
	return () => {
		state = (state + 0x6d2b79f5) | 0;
		let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
		mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
		return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
	};
}

describe("random histories", () => {
	it("never leave the published playlist without a file, nor the files of a job forever", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		for (let seed = 1; seed <= 400; seed += 1) {
			const random = randomOf(seed);
			const subject = video();
			const running: Array<Job & { step: number }> = [];
			const reported: Job[] = [];
			let launchedCount = 0;
			for (let step = 0; step < 40; step += 1) {
				vi.setSystemTime(Date.now() + random() * 12 * HOUR);
				// Past its ticket nobody hears of a job.
				for (const job of [...running])
					if (Date.now() - job.launchedAt > JOB_TICKET_TTL_SECONDS * 1000) running.splice(running.indexOf(job), 1);
				const job = running[Math.floor(random() * running.length)];
				const dice = random();
				if (!job || dice < 0.25) {
					launchedCount += 1;
					const launched = await subject.launch(runId(launchedCount), { hasHls: random() < 0.8 });
					running.push({ ...launched, step: 0 });
				} else if (dice < 0.35) {
					running.splice(running.indexOf(job), 1);
				} else if (dice < 0.45 && reported.length > 0) {
					const again = reported[Math.floor(random() * reported.length)] as Job;
					if (Date.now() - again.launchedAt < JOB_TICKET_TTL_SECONDS * 1000) await subject.report(again);
				} else {
					await [subject.upload, subject.publish, subject.report][job.step]?.(job);
					job.step += 1;
					if (job.step === 3) {
						running.splice(running.indexOf(job), 1);
						reported.push(job);
					}
				}
				expect(subject.missing(), `seed ${seed}, step ${step}`).toEqual([]);
			}
			// Everything that was running ended. Two more, and only theirs are left.
			vi.setSystemTime(Date.now() + 2 * JOB_TICKET_TTL_SECONDS * 1000);
			const last = [await subject.launch(runId(9001)), await subject.launch(runId(9002))];
			for (const job of last) await subject.complete(job);
			expect(subject.runs(), `seed ${seed}`).toEqual(new Set(last.map(({ run }) => run)));
			expect(subject.keys.objects.size, `seed ${seed}`).toBe(2);
		}
	});
});
