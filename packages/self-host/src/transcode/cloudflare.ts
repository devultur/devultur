// Runner on top of Cloudflare Containers (GA 2026-04): a `TranscodeContainer` Durable Object per video starts
// the same image (`infra/transcode/Dockerfile`) with `ctx.container.start()` and the `durable_object`
// scheduling policy (image and instance chosen at runtime). Same deployment and same account as the Worker.
// The DO class lives in container.ts (it imports `cloudflare:workers`); the testable bits live here.
import { JOB_TICKET_HEADER, originalVersionOf } from "./job-ticket";
import {
	envWithScript,
	type LaunchResult,
	notConfigured,
	RUN_SCRIPT_COMMAND,
	SCRIPT_ENV_VAR,
	type TranscodeJob,
	TranscodeLaunchErrorCode,
	type TranscodeRunner,
} from "./runner";

/** Name of the image in `[containers.images.<name>]` in wrangler.toml. */
export const CONTAINER_IMAGE_NAME = "transcode";
export const DEFAULT_CF_INSTANCE = "standard-4";
const JOB_REF_PREFIX = "cf-";

// vCPU per instance type (developers.cloudflare.com/containers/platform-details/limits, 2026-10).
const INSTANCE_VCPUS: Record<string, number> = {
	lite: 1 / 16,
	basic: 1 / 4,
	"standard-1": 1 / 2,
	"standard-2": 1,
	"standard-3": 2,
	"standard-4": 4,
};

/**
 * A custom instance size, with Cloudflare's own field names. Limits (2026-12): 1/16 to 4 vCPU, 256 MiB to 12 GiB of
 * memory, 2 to 20 GB of disk.
 */
export interface CustomInstance {
	vcpu: number;
	memoryMib: number;
	diskMb: number;
}

/** A predefined instance type (`standard-4`) or a custom size. */
export type ContainerInstance = string | CustomInstance;

export interface ContainerLaunchRequest {
	env: Record<string, string>;
	instance: ContainerInstance;
}

export interface ContainerLaunchResult {
	alreadyRunning: boolean;
	/** Of the run that goes on, when it's `alreadyRunning`. */
	ticket?: string;
}

/** RPC surface of the DO (what the Worker calls on the stub). */
export interface TranscodeContainerRpc {
	launch(request: ContainerLaunchRequest): Promise<ContainerLaunchResult>;
	cancel(): Promise<void>;
	ended?(ticket: string, isHandled: boolean): Promise<void>;
}

/** `TRANSCODE_CONTAINER` binding (DurableObjectNamespace<TranscodeContainer>), typed by what's actually used. */
export interface TranscodeContainerNamespace {
	idFromName(name: string): DurableObjectId;
	get(id: DurableObjectId): TranscodeContainerRpc;
}

interface CloudflareRunnerEnv {
	TRANSCODE_CONTAINER?: TranscodeContainerNamespace;
	/** A predefined type (`standard-4`) or a custom size as JSON: `{"vcpu":4,"memoryMib":4096,"diskMb":20000}`. */
	CF_TRANSCODE_INSTANCE?: string | CustomInstance;
}

const CUSTOM_LIMITS = {
	vcpu: { min: 1 / 16, max: 4 },
	memoryMib: { min: 256, max: 12 * 1024 },
	diskMb: { min: 2000, max: 20_000 },
} as const;

function isWithin(value: unknown, { min, max }: { min: number; max: number }): value is number {
	return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function parseCustomInstance(raw: string | CustomInstance): CustomInstance | null {
	let value: unknown = raw;
	if (typeof raw === "string") {
		try {
			value = JSON.parse(raw);
		} catch {
			return null;
		}
	}
	const { vcpu, memoryMib, diskMb } = (value ?? {}) as Partial<CustomInstance>;
	if (!isWithin(vcpu, CUSTOM_LIMITS.vcpu)) return null;
	if (!isWithin(memoryMib, CUSTOM_LIMITS.memoryMib) || !Number.isInteger(memoryMib)) return null;
	if (!isWithin(diskMb, CUSTOM_LIMITS.diskMb) || !Number.isInteger(diskMb)) return null;
	return { vcpu, memoryMib, diskMb };
}

/** `CF_TRANSCODE_INSTANCE` → the instance to start and its vCPU. Null when it's neither a known type nor a valid size. */
export function resolveInstance(
	raw: string | CustomInstance | undefined,
): { instance: ContainerInstance; cpus: number } | null {
	const named = typeof raw === "string" ? raw.trim() : raw;
	if (!named) return { instance: DEFAULT_CF_INSTANCE, cpus: INSTANCE_VCPUS[DEFAULT_CF_INSTANCE] ?? 0 };
	if (typeof named === "string" && named in INSTANCE_VCPUS)
		return { instance: named, cpus: INSTANCE_VCPUS[named] ?? 0 };
	const custom = parseCustomInstance(named);
	return custom ? { instance: custom, cpus: custom.vcpu } : null;
}

/** One DO per video, with one container: the same request keeps the run in progress, and a different one replaces it. */
export function createCloudflareContainerRunner(env: CloudflareRunnerEnv): TranscodeRunner {
	const resolved = resolveInstance(env.CF_TRANSCODE_INSTANCE);
	const namespace = env.TRANSCODE_CONTAINER;
	const stubFor = (videoId: string) => namespace?.get(namespace.idFromName(videoId));

	async function launch(job: TranscodeJob): Promise<LaunchResult> {
		const stub = stubFor(job.videoId);
		if (!stub) return notConfigured("TRANSCODE_CONTAINER binding is required for TRANSCODE_RUNNER=cloudflare");
		if (!resolved) {
			return notConfigured(
				`Invalid CF_TRANSCODE_INSTANCE ${JSON.stringify(env.CF_TRANSCODE_INSTANCE)}: a type (standard-4) or {"vcpu","memoryMib","diskMb"}`,
			);
		}

		try {
			const result = await stub.launch({ env: envWithScript(job), instance: resolved.instance });
			if (result.alreadyRunning) console.warn(`[transcode] cloudflare: ${job.videoId} already running, reusing it`);
			const jobRef = `${JOB_REF_PREFIX}${job.videoId}`;
			return { ok: true, jobRef, ...(result.alreadyRunning ? { alreadyRunning: true, ticket: result.ticket } : {}) };
		} catch (error) {
			console.error("[transcode] cloudflare: container launch failed:", error);
			return {
				ok: false,
				status: 503,
				error: "Failed to start transcode container",
				code: TranscodeLaunchErrorCode.UNAVAILABLE,
				detail: String(error),
			};
		}
	}

	async function cancel(jobRef: string): Promise<void> {
		await stubFor(jobRef.replace(JOB_REF_PREFIX, ""))?.cancel();
	}

	async function ended(videoId: string, ticket: string, isHandled: boolean): Promise<void> {
		const tell = async () => stubFor(videoId)?.ended?.(ticket, isHandled);
		await tell().catch(tell);
	}

	return { name: "cloudflare", cpus: resolved?.cpus ?? 0, launch, cancel, ended };
}

// --- Durable Object side (used by container.ts) ---

/** `ctx.container` with the `durable_object` policy API (workers-types doesn't ship it yet). */
export interface ContainerHandle {
	readonly running: boolean;
	readonly images?: Record<string, string>;
	start(options: {
		image?: string;
		instance?: ContainerInstance;
		enableInternet: boolean;
		entrypoint?: string[];
		env?: Record<string, string>;
	}): void;
	monitor(): Promise<void>;
	destroy(error?: unknown): Promise<void>;
	setInactivityTimeout?(durationMs: number | bigint): Promise<void>;
}

/** Starts the container if it isn't already running. Returns the exit promise (`monitor()`) to watch it. */
export function startTranscodeContainer(
	container: ContainerHandle | undefined,
	request: ContainerLaunchRequest,
): { alreadyRunning: boolean; exited: Promise<void> | null } {
	if (!container) throw new Error("Containers are not configured for this Durable Object (see [[containers]])");
	if (container.running) return { alreadyRunning: true, exited: null };

	const image = container.images?.[CONTAINER_IMAGE_NAME];
	if (!image) throw new Error(`Missing [containers.images.${CONTAINER_IMAGE_NAME}] in the wrangler config`);

	container.start({
		image,
		instance: request.instance,
		// Downloads the raw and uploads the renditions over HTTP to the Worker → needs internet egress.
		enableInternet: true,
		entrypoint: ["sh", "-c", RUN_SCRIPT_COMMAND],
		env: request.env,
	});
	return { alreadyRunning: false, exited: container.monitor() };
}

function exitCodeOf(error: unknown): number | undefined {
	const exitCode = (error as { exitCode?: unknown } | null)?.exitCode;
	return typeof exitCode === "number" ? exitCode : undefined;
}

/**
 * Did the exit go unreported by the script? Its `trap` sends `transcode.failed` and exits with 1, or with 255 if the
 * report didn't get through. A signal (≥128: OOM-kill 137, SIGTERM 143 from a host restart) or a stop with no exit code
 * kills `sh` without the trap → we have to report it from outside so the video doesn't get stuck in "transcoding".
 */
export function isUnreportedCrash(error: unknown): boolean {
	const exitCode = exitCodeOf(error);
	return exitCode === undefined || exitCode >= 128;
}

/** The run a Durable Object looks after. It's stored, so there are no secrets in it: the ticket only names the job. */
export interface ContainerRun {
	/** What it converts and how: tells a repeated request from a replaced original or another preset. */
	work: string;
	videoId: string;
	callbackUrl: string;
	ticket?: string;
	/** The Worker received how it ended: its container only has to exit. */
	isOver?: boolean;
	/** The Worker told the app how it ended. Until then, its report may be lost. */
	isHandled?: boolean;
	/** How many times the run that was going to replace it didn't start, and it was reported for that. */
	givenUp?: number;
	/** A launch was stopping it. */
	isStopped?: boolean;
}

export async function containerRunOf(env: Record<string, string>): Promise<ContainerRun> {
	const { JOB_TICKET: ticket, INPUT_KEY, RESOURCE_SECURITY, VIDEO_ID = "", CALLBACK_URL = "" } = env;
	const parts = [originalVersionOf(ticket), INPUT_KEY, env[SCRIPT_ENV_VAR], RESOURCE_SECURITY];
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(parts)));
	const work = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
	return { work, videoId: VIDEO_ID, callbackUrl: CALLBACK_URL, ...(ticket ? { ticket } : {}) };
}

export const REPORT_ATTEMPTS = 4;
const REPORT_RETRY_MS = 1000;

/** Emits `transcode.failed` to the Worker's webhook, as the script does. It's the last word on the job, so it insists. */
export async function reportContainerCrash(
	run: ContainerRun,
	secret: string,
	error: unknown,
	isNews = () => true,
): Promise<void> {
	if (!run.callbackUrl || !run.videoId) return;
	const exitCode = exitCodeOf(error);
	const init = {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${secret}`,
			...(run.ticket ? { [JOB_TICKET_HEADER]: run.ticket } : {}),
		},
		body: JSON.stringify({
			event: "transcode.failed",
			videoId: run.videoId,
			// The runtime text doesn't travel: this event gets forwarded to the client's webhook. It was already logged.
			error: `transcode container stopped (${exitCode === undefined ? "unexpectedly" : `exit ${exitCode}`})`,
			reason: "internal",
			retriable: true,
		}),
	};
	for (let attempt = 1; attempt <= REPORT_ATTEMPTS && isNews(); attempt++) {
		const response = await fetch(run.callbackUrl, init).catch(() => undefined);
		if (response?.ok) return;
		console.error("[transcode] cloudflare: crash report failed:", response?.status ?? "unreachable", attempt);
		if (attempt < REPORT_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, REPORT_RETRY_MS * attempt));
	}
}

/**
 * How long one alarm keeps the Durable Object awake while its container runs. The runtime evicts a Durable Object
 * that has no work for about a minute or two, and the container goes with it: without this, a job longer than that
 * died mid-encode with no event (the video stayed "transcoding"). Well under the 15 min an alarm handler may run.
 */
export const KEEP_AWAKE_SLICE_MS = 60_000;

/**
 * Holds the caller (the Durable Object's alarm) awake until the container exits or `sliceMs` passes. True when the
 * slice ran out with the container still running: the caller schedules the next alarm.
 */
export async function holdAwake(
	container: Pick<ContainerHandle, "running">,
	exited: Promise<void>,
	sliceMs = KEEP_AWAKE_SLICE_MS,
): Promise<boolean> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const sliceEnded = new Promise<"slice">((resolve) => {
		timer = setTimeout(() => resolve("slice"), sliceMs);
	});
	const outcome = await Promise.race([exited.then(() => "exited" as const), sliceEnded]);
	clearTimeout(timer);
	return outcome === "slice" && container.running;
}
