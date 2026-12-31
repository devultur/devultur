// Random histories of one video on the `cloudflare` runner: repeated and different requests, crashes, containers that
// exit late, restarts of the Durable Object at any moment, and an app that asks again from inside its webhook. The
// object, the callback route and the job status are the real ones; the container and the network are simulated.
// TRANSCODE_HISTORIES and TRANSCODE_SEED run more of them, or others.
import { AsyncLocalStorage } from "node:async_hooks";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WORKER_SECRETS, workerWithMiddleware } from "../plugins/worker-secret-auth-test-env";
import { clientWebhookKvKey } from "../routes/webhooks";
import { createCloudflareContainerRunner, type TranscodeContainerRpc } from "./cloudflare";
import { JOB_TICKET_HEADER, originalVersionOf, signJobTicket } from "./job-ticket";
import { readStatus, writeQueuedStatus } from "./status";

vi.mock("cloudflare:workers", () => ({
	DurableObject: class {
		constructor(
			public ctx: unknown,
			public env: unknown,
		) {}
	},
}));

const { TranscodeContainer } = await import("./container");

const HISTORIES = Number(process.env.TRANSCODE_HISTORIES ?? 60);
const FIRST_SEED = Number(process.env.TRANSCODE_SEED ?? 1);
const STEPS = 14;
const VIDEO_ID = "vid1";
const APP_URL = "https://app.example.com/hooks";
const CALLBACK_URL = "https://media.example/v1/webhooks/transcode";
const SIGN_SECRET = "delivery";

const never = () => new Promise<never>(() => {});
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function randomOf(seed: number) {
	let state = seed * 2654435761;
	return () => {
		state = (state + 0x6d2b79f5) | 0;
		let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
		mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
		return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
	};
}

/** Signatures and digests in progress: they're real, and take real time. */
let signing = 0;

function countingCrypto(real: Crypto): Crypto {
	const subtle = new Proxy(real.subtle, {
		get(target, name) {
			const method = Reflect.get(target, name) as (...args: unknown[]) => Promise<unknown>;
			return (...args: unknown[]) => {
				signing++;
				return method.apply(target, args).finally(() => signing--);
			};
		},
	});
	return {
		subtle,
		getRandomValues: real.getRandomValues.bind(real),
		randomUUID: real.randomUUID.bind(real),
	} as unknown as Crypto;
}

/** Lets the timers of `ms` ring. The simulated clock waits for the signatures. */
async function pass(ms: number) {
	for (let elapsed = 0; elapsed < ms; elapsed += 25) {
		await vi.advanceTimersByTimeAsync(25);
		while (signing > 0) await new Promise((resolve) => setImmediate(resolve));
	}
}

interface Boot {
	isDead: boolean;
	object: TranscodeContainerRpc & { alarm(): Promise<void> };
	died: Promise<never>;
	die(): void;
}
/** `work`: what was asked for. `ends`: the ends that the Worker received, which the app was told of. */
interface Started {
	work: string;
	ticket: string;
}

class Video {
	readonly saved = new Map<string, unknown>();
	readonly entries = new Map<string, string>([[clientWebhookKvKey(VIDEO_ID), APP_URL]]);
	readonly inBoot = new AsyncLocalStorage<Boot>();
	readonly started: Started[] = [];
	readonly heard: { event: string }[] = [];
	readonly problems: string[] = [];
	lastAccepted?: string;
	alarmAt?: number;
	boot!: Boot;
	/** The process in the container. `kill`: how whoever watches it sees it exit. */
	process?: { exited: Promise<void>; exit(error?: unknown): void };
	private readonly app = workerWithMiddleware(async (_context, next) => next());

	constructor(readonly random: () => number) {
		this.restart();
		vi.stubGlobal("fetch", (url: string, init: RequestInit) => this.fetch(url, init));
	}

	delay = (max: number) => sleep(this.random() * max);

	readonly kv = {
		get: async (key: string, type?: string) => {
			await this.delay(30);
			const value = this.entries.get(key) ?? null;
			return value !== null && type === "json" ? JSON.parse(value) : value;
		},
		put: async (key: string, value: string) => {
			await this.delay(30);
			this.entries.set(key, value);
		},
		delete: async (key: string) => void this.entries.delete(key),
	} as unknown as KVNamespace;

	private async fetch(url: string, init: RequestInit): Promise<Response> {
		if (url === APP_URL) return this.tellApp(JSON.parse(String(init.body)));
		const boot = this.inBoot.getStore();
		if (boot?.isDead) return never();
		await this.delay(300);
		if (boot?.isDead) return never();
		if (this.random() < 0.1) throw new Error("connection lost");
		return this.report(init);
	}

	/** The Worker receives a report. It isn't the Durable Object: it goes on if the object restarts. */
	private report(init: RequestInit): Promise<Response> {
		const bucket = { head: async () => null, get: async () => null, list: async () => ({ objects: [] }) };
		const env = {
			...WORKER_SECRETS,
			DELIVERY_SIGN_SECRET: SIGN_SECRET,
			MEDIA_KV: this.kv,
			MEDIA_BUCKET: bucket,
			TRANSCODE_CONTAINER: this.namespace,
		};
		return this.inBoot.exit(async () => this.app.request(CALLBACK_URL, init, env as never));
	}

	private async tellApp(event: { event: string }): Promise<Response> {
		this.heard.push(event);
		const isRetry = event.event === "transcode.failed" && this.random() < 0.5 && this.heard.length < 40;
		// Asks again before it answers: the container of the run that failed still waits for that answer.
		if (isRetry && this.lastAccepted) await this.ask(this.lastAccepted);
		return new Response(null, { status: 204 });
	}

	private readonly namespace = {
		idFromName: (name: string) => name as never,
		get: () => ({
			launch: (request: never) => this.call((object) => object.launch(structuredClone(request))),
			cancel: () => this.call((object) => object.cancel()),
			ended: (ticket: string) => this.call((object) => object.ended?.(ticket) ?? Promise.resolve()),
		}),
	};

	private async call<T>(method: (object: Boot["object"]) => Promise<T>): Promise<T> {
		await this.delay(50);
		const { boot } = this;
		return Promise.race([this.inBoot.run(boot, () => method(boot.object)), boot.died]);
	}

	restart() {
		this.boot?.die();
		let die = () => {};
		const died = new Promise<never>((_resolve, reject) => {
			die = () => reject(new Error("The Durable Object restarted"));
		});
		died.catch(() => {});
		const boot = { isDead: false, died } as Boot;
		boot.die = () => {
			boot.isDead = true;
			die();
		};
		const alive =
			<Args extends unknown[], T>(work: (...args: Args) => T | Promise<T>) =>
			async (...args: Args): Promise<T> =>
				boot.isDead ? never() : work(...args);
		const storage = {
			get: alive((key: string) => structuredClone(this.saved.get(key))),
			put: alive((key: string, value: unknown) => void this.saved.set(key, structuredClone(value))),
			delete: alive((key: string) => this.saved.delete(key)),
			setAlarm: alive((at: number) => this.setAlarm(at)),
		};
		const video = this;
		const container = {
			images: { transcode: "image" },
			get running() {
				return Boolean(video.process);
			},
			start: ({ env }: { env: Record<string, string> }) => {
				if (boot.isDead) throw new Error("dead");
				this.start(env);
			},
			monitor: () => {
				const exited = this.process?.exited ?? Promise.reject(new Error("not running"));
				return exited.then(
					() => (boot.isDead ? never() : undefined),
					(error) => (boot.isDead ? never() : Promise.reject(error)),
				);
			},
			destroy: async (error: unknown) => {
				const { process } = this;
				if (boot.isDead) return never();
				if (!process) return;
				await this.delay(3000);
				// Who destroyed it sees its own error; a later object, a clean exit.
				process.exit(boot.isDead ? undefined : error);
			},
			setInactivityTimeout: async () => {},
		};
		const env = { TRANSCODE_WEBHOOK_SECRET: WORKER_SECRETS.TRANSCODE_WEBHOOK_SECRET };
		boot.object = new TranscodeContainer({ container, storage } as never, env) as never;
		this.boot = boot;
		// An alarm that was running when the object restarted rings again.
		if (this.alarmAt !== undefined || this.saved.size > 0) this.setAlarm(Date.now() + this.random() * 2000);
	}

	private setAlarm(at: number) {
		this.alarmAt = at;
		const { boot } = this;
		setTimeout(
			() => {
				if (boot.isDead || this.alarmAt !== at) return;
				this.alarmAt = undefined;
				void this.inBoot.run(boot, () => boot.object.alarm()).catch(() => {});
			},
			Math.max(0, at - Date.now()),
		);
	}

	private start(env: Record<string, string>) {
		if (this.process) this.problems.push("two containers at once");
		if (this.random() < 0.05) throw new Error("no capacity");
		let resolve = () => {};
		let reject = (_error: unknown) => {};
		const exited = new Promise<void>((done, fail) => {
			resolve = done;
			reject = fail;
		});
		exited.catch(() => {});
		const process = {
			exited,
			exit: (error?: unknown) => {
				if (this.process === process) this.process = undefined;
				if (error) reject(error);
				else resolve();
			},
		};
		this.process = process;
		this.started.push({
			work: `${originalVersionOf(env.JOB_TICKET)}/${atob(env.TRANSCODE_SCRIPT_B64 ?? "")}`,
			ticket: env.JOB_TICKET ?? "",
		});
		void this.inBoot.exit(() => this.script(process, env.JOB_TICKET ?? ""));
	}

	/** What the script does: it reports, insists until the Worker answers, and exits. */
	private async script(process: NonNullable<Video["process"]>, ticket: string) {
		const isAlive = () => this.process === process;
		const send = async (event: string, attempts = 5) => {
			for (let attempt = 0; attempt < attempts && isAlive(); attempt++) {
				await this.delay(200);
				if (!isAlive()) return;
				const headers = {
					"Content-Type": "application/json",
					Authorization: `Bearer ${WORKER_SECRETS.TRANSCODE_WEBHOOK_SECRET}`,
					[JOB_TICKET_HEADER]: ticket,
				};
				const body = JSON.stringify({ event, videoId: VIDEO_ID, duration: 10, retriable: true });
				if ((await this.report({ method: "POST", headers, body })).ok) return;
			}
		};
		await send("transcode.started");
		await this.delay(20_000);
		const hasFailed = this.random() < 0.25;
		await send(hasFailed ? "transcode.failed" : "transcode.complete");
		await this.delay(500);
		if (isAlive()) process.exit(hasFailed ? { exitCode: 1 } : undefined);
	}

	/** `POST /v1/transcode`, without what doesn't matter here. */
	async ask(work: string) {
		const [originalVersion, script = ""] = work.split("/");
		const { ticket, run } = await signJobTicket(SIGN_SECRET, { videoId: VIDEO_ID, originalVersion });
		const runner = createCloudflareContainerRunner({ TRANSCODE_CONTAINER: this.namespace as never });
		const env = { INPUT_KEY: "raw.mp4", VIDEO_ID, CALLBACK_URL, JOB_TICKET: ticket };
		const launch = await runner.launch({ videoId: VIDEO_ID, script, env });
		if (!launch.ok) return;
		this.lastAccepted = work;
		if (!launch.alreadyRunning)
			await writeQueuedStatus(this.kv, VIDEO_ID, { jobRef: launch.jobRef, runner: runner.name, run });
	}
}

beforeEach(() => {
	vi.stubGlobal("crypto", countingCrypto(crypto));
	vi.useFakeTimers({ now: Date.UTC(2026, 11, 31), toFake: ["setTimeout", "clearTimeout", "Date"] });
	for (const method of ["error", "warn", "info", "log"] as const)
		vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

async function live(seed: number): Promise<string[]> {
	vi.clearAllTimers();
	const random = randomOf(seed);
	const video = new Video(random);
	const works = ["v1/720p", "v1/1080p", "v2/720p"];
	for (let step = 0; step < STEPS; step++) {
		const dice = random();
		if (dice < 0.5) void video.ask(works[Math.floor(random() * works.length)] ?? "");
		else if (dice < 0.6) video.process?.exit({ exitCode: random() < 0.5 ? 137 : undefined });
		else if (dice < 0.75) video.restart();
		else if (dice < 0.8) {
			video.process?.exit();
			video.restart();
		}
		await pass(random() < 0.5 ? random() * 1500 : random() * 12_000);
	}
	// Nothing else happens: whatever was in progress has to end.
	await pass(120_000);
	const { problems, started, heard } = video;
	const last = started.at(-1);
	if (!last) return problems;
	const status = await Promise.all([readStatus(video.kv, VIDEO_ID), pass(100)]).then(([record]) => record);
	if (video.process) problems.push("a container never exited");
	if (last.work !== video.lastAccepted)
		problems.push(`converted ${last.work}, and ${video.lastAccepted} was asked for last`);
	if (status?.status !== "completed" && status?.status !== "failed") problems.push(`the video stays ${status?.status}`);
	if (!heard.some(({ event }) => event !== "transcode.started")) problems.push("the app never heard of an end");
	return problems;
}

it("always converts what was asked for last, one container at a time, and says how it ended", async () => {
	for (let seed = FIRST_SEED; seed < FIRST_SEED + HISTORIES; seed++)
		expect(await live(seed), `history ${seed}`).toEqual([]);
}, 600_000);
