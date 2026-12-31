// Random histories of one video on the `cloudflare` runner: repeated and different requests, replaced originals, crashes,
// containers that take long to exit, restarts of the Durable Object at any moment, KV writes that fail, and an app that
// asks again from inside its webhook. The object and the routes are the real ones; the container, its script, KV and the
// network are simulated. Not simulated: KV that answers an old record.
// TRANSCODE_HISTORIES and TRANSCODE_SEED run more of them, or others.
import { AsyncLocalStorage } from "node:async_hooks";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WORKER_SECRETS, withWorkerAuth, workerWithMiddleware } from "../plugins/worker-secret-auth-test-env";
import { clientWebhookKvKey } from "../routes/webhooks";
import type { ContainerLaunchRequest, TranscodeContainerRpc } from "./cloudflare";
import { JOB_TICKET_HEADER, originalVersionOf, verifyJobTicket } from "./job-ticket";
import { readStatus } from "./status";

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
const API_URL = "https://media.example/v1";
const RAW_KEY = `public/video/${VIDEO_ID}/raw.mp4`;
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
/** `work`: which original it converts, and to what. */
interface Started {
	work: string;
	ticket: string;
}

const claimsOf = (ticket: string) =>
	JSON.parse(atob((ticket.split(".")[1] ?? "").replace(/-/g, "+").replace(/_/g, "/")));
const secondOf = (ticket: string): number => claimsOf(ticket).iat;
const workOf = (env: Record<string, string>) => `${originalVersionOf(env.JOB_TICKET)}/${env.PRESET}`;

class Video {
	readonly saved = new Map<string, unknown>();
	readonly entries = new Map<string, string>([[clientWebhookKvKey(VIDEO_ID), APP_URL]]);
	readonly inBoot = new AsyncLocalStorage<Boot>();
	readonly started: Started[] = [];
	readonly heard: string[] = [];
	/** Tickets of the runs whose completion the Worker took. */
	readonly completed = new Set<string>();
	/** Requests that nobody answered yet. */
	waiting = 0;
	version = 1;
	readonly problems: string[] = [];
	/** What the object answered yes to last, and what the app had heard by then. */
	lastAccepted?: { work: string; heard: number };
	alarmAt?: number;
	isAlarmRunning = false;
	boot!: Boot;
	/** The process in the container. `kill`: how whoever watches it sees it exit. */
	process?: { exited: Promise<void>; exit(error?: unknown): void };
	private readonly app = workerWithMiddleware(async (_context, next) => next());

	constructor(readonly random: () => number) {
		this.restart();
		vi.stubGlobal("fetch", (url: string, init: RequestInit) => this.fetch(url, init));
	}

	delay = (max: number) => sleep(this.random() * max);

	/** Whether something fails now. At most three times for each run: a crash is reported four times, not for ever. */
	private isFault(chance: number, runId: string) {
		const faults = this.faults.get(runId) ?? 0;
		if (faults === 3 || this.random() >= chance) return false;
		this.faults.set(runId, faults + 1);
		return true;
	}
	private readonly faults = new Map<string, number>();

	readonly kv = {
		get: async (key: string, type?: string) => {
			await this.delay(30);
			const value = this.entries.get(key) ?? null;
			return value !== null && type === "json" ? JSON.parse(value) : value;
		},
		put: async (key: string, value: string) => {
			await this.delay(30);
			if (key.startsWith("transcode-status:") && this.isFault(0.05, JSON.parse(value).run?.runId))
				throw new Error("KV PUT failed: 429");
			this.entries.set(key, value);
		},
		delete: async (key: string) => void this.entries.delete(key),
	} as unknown as KVNamespace;

	private async fetch(url: string, init: RequestInit): Promise<Response> {
		if (url === APP_URL) return this.tellApp(JSON.parse(String(init.body)));
		const boot = this.inBoot.getStore();
		if (boot?.isDead) return never();
		this.checkReport(new Headers(init.headers).get(JOB_TICKET_HEADER));
		await this.delay(300);
		if (boot?.isDead) return never();
		if (this.isFault(0.1, claimsOf(new Headers(init.headers).get(JOB_TICKET_HEADER) ?? "").jti))
			throw new Error("connection lost");
		return this.request("/webhooks/transcode", init);
	}

	/** The object only reports the run in charge, and never one that ended well. */
	private checkReport(ticket: string | null) {
		if (this.started.at(-1)?.ticket !== ticket) this.problems.push("reported a run that was replaced");
		if (ticket && this.completed.has(ticket)) this.problems.push("reported a run that had completed");
	}

	/** The Worker isn't the Durable Object: it goes on if the object restarts. */
	private request(path: string, init: RequestInit): Promise<Response> {
		const bucket = {
			head: async (key: string) => (key.endsWith(RAW_KEY) ? { version: `v${this.version}`, customMetadata: {} } : null),
			get: async () => null,
			put: async () => ({}),
			delete: async () => {},
			list: async () => ({ objects: [] }),
		};
		const env = {
			...WORKER_SECRETS,
			DELIVERY_SIGN_SECRET: SIGN_SECRET,
			MEDIA_KV: this.kv,
			MEDIA_BUCKET: bucket,
			TRANSCODE_CONTAINER: this.namespace,
		};
		return this.inBoot.exit(async () => this.app.request(API_URL + path, init, env as never));
	}

	private async tellApp({ event }: { event: string }): Promise<Response> {
		if (event !== "transcode.complete" && event !== "transcode.failed") return new Response(null, { status: 204 });
		this.heard.push(event);
		// Asks again before it answers: the container of the run that failed still waits for that answer.
		if (event === "transcode.failed" && this.random() < 0.5 && this.heard.length < 20) await this.ask("hls-720p");
		return new Response(null, { status: 204 });
	}

	private readonly namespace = {
		idFromName: (name: string) => name as never,
		get: () => ({
			launch: async (request: ContainerLaunchRequest) => {
				const result = await this.call((object) => object.launch(structuredClone(request)));
				const work = workOf(request.env);
				const goingOn = this.started.find(({ ticket }) => ticket === result.ticket);
				// One that was signed before the run in progress is served by it: that one was asked for last.
				const isOlder = goingOn && secondOf(request.env.JOB_TICKET ?? "") < secondOf(goingOn.ticket);
				if (goingOn && goingOn.work !== work && !isOlder) this.problems.push("a request was dropped");
				this.lastAccepted = { work: goingOn?.work ?? work, heard: this.heard.length };
				return result;
			},
			cancel: () => this.call((object) => object.cancel()),
			ended: (ticket: string, isHandled: boolean) =>
				this.call((object) => object.ended?.(ticket, isHandled) ?? Promise.resolve()),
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
				await this.delay(this.random() < 0.15 ? 25_000 : 2000);
				// Who destroyed it sees its own error; a later object, a clean exit.
				process.exit(boot.isDead ? undefined : error);
			},
			setInactivityTimeout: async () => {},
		};
		const env = { TRANSCODE_WEBHOOK_SECRET: WORKER_SECRETS.TRANSCODE_WEBHOOK_SECRET };
		boot.object = new TranscodeContainer({ container, storage } as never, env) as never;
		this.boot = boot;
		// An alarm that was running when the object restarted rings again. One that nobody set doesn't.
		if (this.alarmAt !== undefined || this.isAlarmRunning) this.setAlarm(Date.now() + this.random() * 2000);
		this.isAlarmRunning = false;
	}

	private setAlarm(at: number) {
		this.alarmAt = at;
		const { boot } = this;
		setTimeout(
			() => {
				if (boot.isDead || this.alarmAt !== at) return;
				this.alarmAt = undefined;
				this.isAlarmRunning = true;
				void this.inBoot
					.run(boot, () => boot.object.alarm())
					.catch((error) => this.problems.push(`the alarm failed: ${error}`))
					.finally(() => {
						if (!boot.isDead) this.isAlarmRunning = false;
					});
			},
			Math.max(0, at - Date.now()),
		);
	}

	private start(env: Record<string, string>) {
		if (this.process) this.problems.push("two containers at once");
		if (this.random() < 0.05) throw new Error("invalid instance");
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
		this.started.push({ work: workOf(env), ticket: env.JOB_TICKET ?? "" });
		void this.inBoot.exit(() => this.script(process, env.JOB_TICKET ?? ""));
	}

	/** What the script does: it reports, insists until the Worker answers, and exits. */
	private async script(process: NonNullable<Video["process"]>, ticket: string) {
		const isAlive = () => this.process === process;
		// It never gets an answer to how it ended: the object has to report it.
		const isUnheard = this.random() < 0.05;
		const send = async (event: string) => {
			for (let attempt = 0; attempt < 5 && isAlive(); attempt++) {
				await this.delay(200);
				if (!isAlive() || (isUnheard && event !== "transcode.started")) return false;
				const headers = {
					"Content-Type": "application/json",
					Authorization: `Bearer ${WORKER_SECRETS.TRANSCODE_WEBHOOK_SECRET}`,
					[JOB_TICKET_HEADER]: ticket,
				};
				const body = JSON.stringify({ event, videoId: VIDEO_ID, duration: 10, retriable: true });
				if ((await this.request("/webhooks/transcode", { method: "POST", headers, body })).ok) {
					if (event === "transcode.complete") this.completed.add(ticket);
					return true;
				}
			}
			return false;
		};
		await send("transcode.started");
		await this.delay(20_000);
		const hasCompleted = this.random() < 0.75 && (await send("transcode.complete"));
		const exitCode = hasCompleted ? 0 : (await send("transcode.failed")) ? 1 : 255;
		await this.delay(500);
		if (isAlive()) process.exit(exitCode ? { exitCode } : undefined);
	}

	/** The app asks, and asks again if the Worker failed. */
	async ask(preset: string) {
		this.waiting++;
		const init = withWorkerAuth({ method: "POST", body: JSON.stringify({ key: RAW_KEY, preset }) });
		for (let attempt = 0; attempt < 6; attempt++) {
			const { status } = await this.request("/transcode", init);
			if (status !== 200 && status !== 500 && status !== 503) this.problems.push(`the request got a ${status}`);
			if (status !== 500) break;
			await sleep(1000);
		}
		this.waiting--;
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
	for (let step = 0; step < STEPS; step++) {
		const dice = random();
		if (dice < 0.1) video.version++;
		if (dice < 0.5) void video.ask(random() < 0.6 ? "hls-720p" : "hls-adaptive");
		else if (dice < 0.6) video.process?.exit({ exitCode: random() < 0.5 ? 137 : undefined });
		else if (dice < 0.75) video.restart();
		else if (dice < 0.8) {
			video.process?.exit();
			video.restart();
		}
		await pass(random() < 0.5 ? random() * 1500 : random() * 12_000);
	}
	// Nothing else happens: whatever was in progress has to end.
	await pass(300_000);
	const { problems, started, heard, lastAccepted } = video;
	const last = started.at(-1);
	if (video.waiting > 0) problems.push(`${video.waiting} requests never got an answer`);
	if (video.process) problems.push("a container never exited");
	if (!last || !lastAccepted) return problems;
	const reading = Promise.all([readStatus(video.kv, VIDEO_ID), verifyJobTicket(SIGN_SECRET, last.ticket, VIDEO_ID)]);
	await pass(100);
	const [status, run] = await reading;
	if (last.work !== lastAccepted.work)
		problems.push(`converted ${last.work}, and ${lastAccepted.work} was asked for last`);
	if (status?.status !== "completed" && status?.status !== "failed") problems.push(`the video stays ${status?.status}`);
	// The ticket has the launch's time in seconds: two launches in the same one can't be told apart.
	const isAmbiguous = started.filter(({ ticket }) => secondOf(ticket) === secondOf(last.ticket)).length > 1;
	if (!isAmbiguous && status?.run?.runId !== run?.runId) problems.push("the status is of another run");
	if (heard.length === lastAccepted.heard) problems.push("the app never heard how the last request ended");
	return problems;
}

it("converts what was asked for last, one container at a time, answers every request and says how it ended", async () => {
	for (let seed = FIRST_SEED; seed < FIRST_SEED + HISTORIES; seed++)
		expect(await live(seed), `history ${seed}`).toEqual([]);
}, 600_000);
