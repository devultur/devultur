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
	reportContainerCrash,
	startTranscodeContainer,
} from "./cloudflare";

const RUN_KEY = "run";
/** How long a container may take to exit before the launch that waits for it gives up. */
const EXIT_TIMEOUT_MS = 10_000;
/** How long the container stays on without this object, which a deploy restarts. By default it's stopped right away. */
const UNATTENDED_MS = 10 * 60_000;

export class TranscodeContainer extends DurableObject<{ TRANSCODE_WEBHOOK_SECRET?: string }> {
	/** The run in progress, until its container exits and its end is known. */
	private run?: ContainerRun;
	/** Exit of the container, crash report included. */
	private watching: Promise<void> | null = null;
	/** Launches go one at a time: replacing a run waits for its container to exit. */
	private launches: Promise<unknown> = Promise.resolve();
	/** The run that a launch is stopping: nobody has to hear that it failed. */
	private replaced?: ContainerRun;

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
		if (!this.container?.running) {
			await this.start(request, run);
			return { alreadyRunning: false };
		}
		// A container started before runs were stored is kept: there's no telling what it converts.
		if (!current || (!current.isOver && current.work === run.work)) return { alreadyRunning: true };
		if (current.isOver) await this.withinExitTimeout(this.watching);
		else this.replaced = current;
		try {
			await this.stop();
			await this.start(request, run);
		} catch (error) {
			await this.giveUp(current, error);
			throw error;
		}
		return { alreadyRunning: false };
	}

	/** The new run didn't start, and the one it was going to replace won't report anything. */
	private async giveUp(replaced: ContainerRun, error: unknown): Promise<void> {
		// In charge again until it's reported, in case this object restarts.
		this.run = replaced;
		await this.ctx.storage.put(RUN_KEY, replaced);
		await this.report(replaced, error);
		replaced.isOver = true;
		this.replaced = undefined;
		if (!this.container?.running) await this.forget(replaced);
	}

	private async start(request: ContainerLaunchRequest, run: ContainerRun): Promise<void> {
		// Stored before it starts, so a restart of this object can't lose it.
		this.run = run;
		try {
			await this.ctx.storage.put(RUN_KEY, run);
			const { exited } = startTranscodeContainer(this.container, request);
			if (!exited) throw new Error("The transcode container was already running");
			this.watch(run, exited);
		} catch (error) {
			await this.forget(run);
			throw error;
		}
		// The alarm loop keeps this object (and so the container) alive until the container exits.
		await this.ctx.storage.setAlarm(Date.now());
		await this.keepUnattended();
	}

	private async stop(): Promise<void> {
		if (!this.container?.running) return;
		await this.withinExitTimeout(this.container.destroy(new Error("transcode replaced")));
		if (this.container.running) throw new Error("The earlier transcode of this video didn't stop");
	}

	private async withinExitTimeout(exited: Promise<void> | null): Promise<void> {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const timeout = new Promise<void>((resolve) => {
			timer = setTimeout(resolve, EXIT_TIMEOUT_MS);
		});
		await Promise.race([exited, timeout]);
		clearTimeout(timer);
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
		// A container that the object before this one stopped exits without an error too.
		const exited = this.container.monitor().then(() => Promise.reject(new Error("The container exited")));
		this.watch(saved, exited);
		await this.keepUnattended();
		return saved;
	}

	private watch(run: ContainerRun, exited: Promise<void>): void {
		this.watching = exited
			.catch((error) => (isUnreportedCrash(error) ? this.report(run, error, { unlessReplaced: true }) : undefined))
			// One that is being replaced is remembered until the new one starts, or until it's reported.
			.finally(() => (this.replaced === run ? undefined : this.forget(run)));
	}

	private async report(run: ContainerRun, error: unknown, { unlessReplaced = false } = {}): Promise<void> {
		if (run.isOver || (unlessReplaced && this.replaced === run)) return;
		console.error("[transcode] cloudflare: container crashed:", error);
		await reportContainerCrash(run, this.env.TRANSCODE_WEBHOOK_SECRET ?? "", error);
	}

	private async forget(run: ContainerRun): Promise<void> {
		if (this.run !== run) return;
		this.run = undefined;
		this.watching = null;
		await this.ctx.storage.delete(RUN_KEY);
	}

	/** The Worker received how the run of this ticket ended. */
	async ended(ticket: string): Promise<void> {
		const run = this.run ?? (await this.ctx.storage.get<ContainerRun>(RUN_KEY));
		if (run?.ticket !== ticket || (this.run && this.run.ticket !== ticket)) return;
		const ended = Object.assign(this.run ?? run, { isOver: true });
		await this.ctx.storage.put(RUN_KEY, ended);
	}

	async alarm(): Promise<void> {
		await this.resume();
		const container = this.container;
		if (!container || (!container.running && !this.watching)) return;
		this.watching ??= container.monitor().catch(() => {});
		if (await holdAwake(container, this.watching)) await this.ctx.storage.setAlarm(Date.now());
	}

	async cancel(): Promise<void> {
		if (this.container?.running) await this.container.destroy(new Error("transcode cancelled"));
	}
}
