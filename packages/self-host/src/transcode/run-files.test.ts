// The files of each job of a video, through random histories of jobs that complete, fail, overlap, leave no HLS and report
// twice: the published playlist always has all its files, and nothing else stays forever.
import { afterEach, describe, expect, it, vi } from "vitest";
import { markTranscodeCompleted } from "../object-lock/transcode-marker";
import type { WorkerEnv } from "../types";
import { JOB_TICKET_TTL_SECONDS } from "./job-ticket";
import { deleteFailedFiles, deleteSupersededFiles, KEY_RUN_METADATA, runNameOf, runOfFile } from "./run-files";

const HOUR = 60 * 60 * 1000;
const RUN = "a1b2c3d4e5f6";

interface Stored {
	body: string;
	uploaded: Date;
	customMetadata?: Record<string, string>;
}

/** Lists two objects at a time, like R2 does with a long video, and without the metadata nobody asked for. */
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
		list: async ({ prefix, cursor = "", include = [] }: { prefix: string; cursor?: string; include?: string[] }) => {
			const keys = [...objects.keys()].filter((key) => key.startsWith(prefix) && key > cursor).sort();
			const page = keys.slice(0, 2);
			return {
				objects: page.map((key) => {
					const { uploaded, customMetadata } = objects.get(key) as Stored;
					return { key, uploaded, ...(include.includes("customMetadata") ? { customMetadata } : {}) };
				}),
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

function video(visibility = "private", root = "acme/") {
	const media = memoryBucket();
	const keys = memoryBucket();
	const env = { MEDIA_BUCKET: media, KEYS_BUCKET: keys } as unknown as WorkerEnv;
	const location = { root, folder: `${visibility}/video/v1` };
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
	/** The one that plays now, and the ones before it. */
	const published: Job[] = [];
	/** The ones that reported while they were the one that plays. Overlapping jobs can miss it. */
	const reported = new Set<string>();
	const publish = async (job: Job) => {
		if (!job.hasHls) return;
		await media.put(`${hls}playlist.m3u8`, `#EXTM3U\n360p${job.run && `_${job.run}`}.m3u8\n`);
		published.unshift(job);
	};
	const report = async ({ runId }: Job) => {
		if (published[0]?.runId === runId) reported.add(runId);
		const completed = await markTranscodeCompleted(env, "v1", location);
		if (completed) await deleteSupersededFiles(env, completed);
	};
	const fail = ({ run }: Job) => deleteFailedFiles(env, location, run);
	const complete = async (job: Job) => {
		await upload(job);
		await publish(job);
		await report(job);
	};
	/** What is missing for whoever opens the video now, and for whoever was watching the one before. */
	const missing = () => {
		const [now, before] = published;
		const watched = [now, ...(before && reported.has(before.runId) ? [before] : [])].filter((job) => job !== undefined);
		const wanted = watched.flatMap(({ run, runId }) => {
			const suffix = run && `_${run}`;
			const files = [`360p${suffix}.m3u8`, `360p${suffix}_000.ts`, `360p${suffix}_001.ts`];
			const lost = files.filter((name) => !media.objects.has(`${hls}${name}`));
			return run && !keys.objects.has(`${hls}key-${runId}`) ? [...lost, `key-${runId}`] : lost;
		});
		const playing = media.objects.get(`${hls}playlist.m3u8`)?.body ?? "";
		return now && !playing.includes(now.run) ? [...wanted, "playlist.m3u8"] : wanted;
	};
	const keyOf = ({ runId }: Job) => keys.objects.has(`${hls}key-${runId}`);
	return {
		media,
		keys,
		hls,
		launch,
		upload,
		publish,
		report,
		fail,
		complete,
		missing,
		keyOf,
		runs: () => runsOf(media),
	};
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
		["acme/private/video/v1/hls/master.m3u8", undefined],
		["acme/private/video/v1/hls/intro_1.ts", undefined],
		["acme/private/video/v1/hls/audio_descriptions.m3u8", undefined],
		["acme/private/video/v1/hls/720p_notes.m3u8", undefined],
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
		["private", "a marker with a date", []],
		["private", "no marker", []],
		["public", "a marker with a date", [""]],
	])("from before they had a name: in a %s video with %s", async (visibility, marker, left) => {
		vi.useFakeTimers({ toFake: ["Date"] });
		const { media, launch, upload, publish, complete, runs } = video(visibility);
		const unnamed = { runId: "old", run: "", launchedAt: Date.now(), hasHls: true };
		await upload(unnamed);
		await publish(unnamed);
		if (marker !== "no marker")
			await media.put(`acme/__lock/${visibility}/video/v1/transcode-completed`, new Date().toISOString());
		vi.setSystemTime(Date.now() + 30 * 24 * HOUR);
		const jobs = [await launch(runId(1)), await launch(runId(2))] as [Job, Job];
		await complete(jobs[0]);
		expect(runs()).toEqual(new Set(["", jobs[0].run]));
		await complete(jobs[1]);
		// A browser may still have the playlist of a public one, which names them.
		expect(runs()).toEqual(new Set([...left, ...jobs.map(({ run }) => run)]));
	});

	it("stay when the one in between had no HLS", async () => {
		const { launch, complete, runs } = video();
		const jobs = [await launch(runId(1)), await launch(runId(2), { hasHls: false }), await launch(runId(3))] as Job[];
		for (const job of jobs) await complete(job);
		expect(runs()).toEqual(new Set([jobs[0]?.run, jobs[2]?.run]));
	});

	it("go with the next job when they couldn't be deleted", async () => {
		const { media, launch, upload, publish, report, complete, runs } = video();
		const jobs = [];
		for (const position of [1, 2, 3, 4]) jobs.push(await launch(runId(position)));
		const [first, second, third, fourth] = jobs as [Job, Job, Job, Job];
		await complete(first);
		await complete(second);
		await upload(third);
		await publish(third);
		const remove = media.delete;
		media.delete = async () => Promise.reject(new Error("R2 is down"));
		await expect(report(third)).rejects.toThrow("R2 is down");
		media.delete = remove;
		await complete(fourth);
		expect(runs()).toEqual(new Set([third.run, fourth.run]));
	});

	it("go before their keys", async () => {
		const { media, keys, launch, complete } = video();
		const order: string[] = [];
		for (const [name, bucket] of Object.entries({ media, keys })) {
			const remove = bucket.delete;
			bucket.delete = async (deleted) => {
				order.push(name);
				await remove(deleted);
			};
		}
		for (const position of [1, 2, 3]) await complete(await launch(runId(position)));
		expect([...new Set(order)]).toEqual(["media", "keys"]);
	});

	it("go without the files that the app keeps in the same folder, nor their keys", async () => {
		const { media, keys, hls, launch, complete } = video();
		const own = [`${hls}chapters.vtt`, `${hls}master.m3u8`, `${hls}intro_1.ts`];
		for (const key of own) await media.put(key, "the app's");
		await keys.put(`${hls}chapters.vtt/key-1`, "key");
		for (const position of [1, 2, 3]) await complete(await launch(runId(position)));
		for (const key of own) expect(media.objects.has(key), key).toBe(true);
		expect(keys.objects.has(`${hls}chapters.vtt/key-1`)).toBe(true);
	});

	it.each(["acme/", "private/", "files__lock/"])("stay while the video is retained (in %s)", async (root) => {
		const { media, launch, complete, fail, upload, runs } = video("private", root);
		await media.put(`${root}private/video/v1/raw/clip.mp4`, "raw", { customMetadata: { lock: '{"hold":true}' } });
		const jobs = [];
		for (const position of [1, 2, 3]) {
			const job = await launch(runId(position));
			await complete(job);
			jobs.push(job);
		}
		const failed = await launch(runId(4));
		await upload(failed);
		await fail(failed);
		expect(runs()).toEqual(new Set([...jobs, failed].map(({ run }) => run)));
	});
});

describe("the files of a job that failed", () => {
	it("go, key included, and leave the video as it was", async () => {
		const { launch, upload, complete, fail, missing, runs, keyOf } = video();
		const good = await launch(runId(1));
		await complete(good);
		const failed = await launch(runId(2));
		await upload(failed);
		await fail(failed);
		expect(runs()).toEqual(new Set([good.run]));
		expect([good, failed].map(keyOf)).toEqual([true, false]);
		expect(missing()).toEqual([]);
	});

	it("stay when it got to publish them", async () => {
		const { launch, upload, publish, fail, missing } = video();
		const failed = await launch(runId(1));
		await upload(failed);
		await publish(failed);
		await fail(failed);
		expect(missing()).toEqual([]);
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
					if (random() < 0.5) await subject.fail(job);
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
