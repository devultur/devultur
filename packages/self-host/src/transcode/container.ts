// Durable Object that starts the transcode container (`cloudflare` runner). Separate entry
// (`@devultur/self-host/transcode-container`) because it imports `cloudflare:workers`: only the Worker that
// opts into Cloudflare Containers loads it, re-exporting it from its entry:
//   export { TranscodeContainer } from "@devultur/self-host/transcode-container";
import { DurableObject } from "cloudflare:workers";
import {
	type ContainerHandle,
	type ContainerLaunchRequest,
	type ContainerLaunchResult,
	type ContainerRun,
	containerRunOf,
	holdAwake,
	isUnreportedCrash,
	REPORT_ATTEMPTS,
	reportContainerCrash,
	startTranscodeContainer,
} from "./cloudflare";
import { isOlderTicket } from "./job-ticket";

const RUN_KEY = "run";
/** How long a container that is being stopped may take to exit before the launch that waits for it gives up. */
const EXIT_TIMEOUT_MS = 10_000;
/**
 * How long one whose run ended may take to exit by itself before it's stopped. It waits for the Worker's answer, and that
 * answer for the app's, which may be the one asking for this launch.
 */
const LEAVING_TIMEOUT_MS = 2_000;
/** How long the container stays on without this object, which a deploy restarts. By default it's stopped right away. */
const UNATTENDED_MS = 10 * 60_000;
/** How long the Worker may take to tell the app of an end it received, before a crash after it is reported. */
const HANDLING_MS = 10_000;

async function within(timeoutMs: number, exited: Promise<void> | null): Promise<void> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<void>((resolve) => {
		timer = setTimeout(resolve, timeoutMs);
	});
	await Promise.race([exited, timeout]).finally(() => clearTimeout(timer));
}

export class TranscodeContainer extends DurableObject<{ TRANSCODE_WEBHOOK_SECRET?: string }> {
	/** The run in progress, until its container exits and its end is known. */
	private run?: ContainerRun;
	/** Exit of the container, crash report included. */
	private watching: Promise<void> | null = null;
	/** Launches go one at a time: replacing a run waits for its container to exit. */
	private launches: Promise<unknown> = Promise.resolve();
	/** The run that a launch is stopping: nobody has to hear that it failed. */
	private replaced?: ContainerRun;
	/** Of the last launch. In memory only: after a restart, the one in this object's environment is used. */
	private callbackSecret?: string;

	private get container(): ContainerHandle | undefined {
		return this.ctx.container as ContainerHandle | undefined;
	}

	launch(request: ContainerLaunchRequest): Promise<ContainerLaunchResult> {
		const launched = this.launches.then(() => this.launchNext(request));
		this.launches = launched.catch(() => {});
		return launched;
	}

	private async launchNext(request: ContainerLaunchRequest): Promise<ContainerLaunchResult> {
		const run = await containerRunOf(request.env);
		const current = await this.resume();
		const isOn = this.container?.running;
		// Two requests can get here in the other order: the one asked for last goes on.
		const isServed = current && (current.work === run.work || isOlderTicket(run.ticket, current.ticket));
		// A container started before runs were stored is kept: there's no telling what it converts.
		if (isOn && (!current || (!current.isOver && !current.isStopped && isServed)))
			return { alreadyRunning: true, ...(current?.ticket ? { ticket: current.ticket } : {}) };
		if (isOn && current?.isOver) await within(LEAVING_TIMEOUT_MS, this.watching);
		try {
			if (current) await this.willStop(current);
			await this.stop();
			await this.start(request, run);
		} catch (error) {
			if (current) await this.giveUp(current, error);
			throw error;
		}
		return { alreadyRunning: false };
	}

	/**
	 * The new run didn't start: the one it was going to replace is in charge again, and its end is reported. Nobody waits for
	 * that here: the app may ask again from the webhook that the report calls, and that request waits for this one.
	 */
	private async giveUp(replaced: ContainerRun, error: unknown): Promise<void> {
		this.replaced = undefined;
		// Still on: it's reported when it exits.
		if (this.container?.running) return;
		// Not for ever: the app may ask again from that report's webhook, and start nothing again.
		const givenUp = (replaced.givenUp ?? 0) + 1;
		if (givenUp > REPORT_ATTEMPTS) return this.forget(replaced);
		this.run = Object.assign(replaced, { givenUp });
		await Promise.all([this.ctx.storage.put(RUN_KEY, replaced), this.ctx.storage.setAlarm(Date.now())]);
		this.watch(replaced, Promise.reject(error));
	}

	private async start(request: ContainerLaunchRequest, run: ContainerRun): Promise<void> {
		// Stored before it starts, and with an alarm, so a restart of this object can't lose it.
		this.run = run;
		this.callbackSecret = request.env.CALLBACK_SECRET;
		try {
			await Promise.all([this.ctx.storage.put(RUN_KEY, run), this.ctx.storage.setAlarm(Date.now())]);
			const { exited } = startTranscodeContainer(this.container, request);
			if (!exited) throw new Error("The transcode container was already running");
			this.watch(run, exited);
		} catch (error) {
			await this.forget(run);
			throw error;
		}
		// The alarm loop keeps this object (and so the container) alive until the container exits.
		await this.ctx.storage.setAlarm(Date.now());
		void this.keepUnattended();
	}

	/** Stored: after a restart, a container that was stopped exits like one that went well. */
	private async willStop(run: ContainerRun): Promise<void> {
		this.replaced = run;
		if (!this.container?.running || run.isHandled) return;
		await this.ctx.storage.put(RUN_KEY, Object.assign(run, { isStopped: true }));
	}

	private async stop(): Promise<void> {
		if (!this.container?.running) return;
		await within(EXIT_TIMEOUT_MS, this.container.destroy(new Error("transcode replaced")));
		if (this.container.running) throw new Error("The earlier transcode of this video didn't stop");
	}

	/** Every instance of this object sets its own. The transcode goes on if it fails. */
	private async keepUnattended(): Promise<void> {
		await this.container
			?.setInactivityTimeout?.(UNATTENDED_MS)
			.catch((error) => console.error("[transcode] cloudflare: no inactivity timeout:", error));
	}

	/**
	 * The run in progress. A restart of this object loses who watched the container: it's watched again or, if it's gone,
	 * its run is reported as failed.
	 */
	private async resume(): Promise<ContainerRun | undefined> {
		if (this.run) return this.run;
		const saved = await this.ctx.storage.get<ContainerRun>(RUN_KEY);
		if (this.run || !saved) return this.run;
		this.run = saved;
		if (!this.container?.running) {
			this.watch(saved, Promise.reject(new Error("The container was gone after a restart")));
			return saved;
		}
		const exited = this.container.monitor();
		this.watch(saved, saved.isStopped ? exited.then(() => Promise.reject(new Error("It was stopped"))) : exited);
		void this.keepUnattended();
		return saved;
	}

	private watch(run: ContainerRun, exited: Promise<void>): void {
		// Not once another run took over, nor while a launch tries to: until then, or until it's reported, it's remembered.
		const isInCharge = () => this.watching === watching && this.replaced !== run;
		const watching: Promise<void> = exited
			.catch((error) => (isUnreportedCrash(error) ? this.report(run, error, isInCharge) : undefined))
			.finally(() => (isInCharge() ? this.forget(run) : undefined));
		this.watching = watching;
	}

	private async report(run: ContainerRun, error: unknown, isInCharge: () => boolean): Promise<void> {
		// An instance that another one took over loses its storage: that one reports.
		const saved = await this.ctx.storage.get<ContainerRun>(RUN_KEY);
		const isNews = () => isInCharge() && !run.isHandled;
		if (saved?.ticket !== run.ticket || !isNews()) return;
		console.error("[transcode] cloudflare: container crashed:", error);
		if (run.isOver) await new Promise((resolve) => setTimeout(resolve, HANDLING_MS));
		await reportContainerCrash(run, this.callbackSecret || this.env.TRANSCODE_WEBHOOK_SECRET || "", error, isNews);
	}

	private async forget(run: ContainerRun): Promise<void> {
		if (this.run !== run) return;
		this.run = undefined;
		this.watching = null;
		await this.ctx.storage.delete(RUN_KEY);
	}

	/** The Worker received how the run of this ticket ended and, once `isHandled`, told the app. */
	async ended(ticket: string, isHandled = false): Promise<void> {
		const run = this.run ?? (await this.ctx.storage.get<ContainerRun>(RUN_KEY));
		if (run?.ticket !== ticket || (this.run && this.run.ticket !== ticket)) return;
		const ended = Object.assign(this.run ?? run, { isOver: true, ...(isHandled ? { isHandled } : {}) });
		await this.ctx.storage.put(RUN_KEY, ended);
	}

	async alarm(): Promise<void> {
		await this.resume();
		const container = this.container;
		if (!container || (!container.running && !this.watching)) return;
		this.watching ??= container.monitor().catch(() => {});
		const isRunning = await holdAwake(container, this.watching);
		// It exited, and whoever replaces it, or its report, isn't done: if this object restarts now, someone has to go on.
		if (isRunning || this.run) await this.ctx.storage.setAlarm(Date.now() + (isRunning ? 0 : 1000));
	}

	async cancel(): Promise<void> {
		if (this.container?.running) await this.container.destroy(new Error("transcode cancelled"));
	}
}
