// Durable Object that starts the transcode container (`cloudflare` runner). Separate entry
// (`@devultur/self-host/transcode-container`) because it imports `cloudflare:workers`: only the Worker that
// opts into Cloudflare Containers loads it, re-exporting it from its entry:
//   export { TranscodeContainer } from "@devultur/self-host/transcode-container";
import { DurableObject } from "cloudflare:workers";
import {
	type ContainerHandle,
	type ContainerLaunchRequest,
	type ContainerLaunchResult,
	holdAwake,
	startTranscodeContainer,
	watchContainer,
} from "./cloudflare";

export class TranscodeContainer extends DurableObject {
	/** Exit of the container this instance started, crash report included. Lost if the runtime restarts the object. */
	private watching: Promise<void> | null = null;

	private get container(): ContainerHandle | undefined {
		return this.ctx.container as ContainerHandle | undefined;
	}

	async launch(request: ContainerLaunchRequest): Promise<ContainerLaunchResult> {
		const started = startTranscodeContainer(this.container, request);
		if (started.exited) {
			this.watching = watchContainer(started.exited, request.env);
			// The alarm loop keeps this object (and so the container) alive until the container exits.
			await this.ctx.storage.setAlarm(Date.now());
		}
		return { alreadyRunning: started.alreadyRunning };
	}

	async alarm(): Promise<void> {
		const container = this.container;
		if (!container?.running) return;
		// After a restart of this object the crash report's env is gone: just wait for the exit.
		this.watching ??= container.monitor().catch(() => {});
		if (await holdAwake(container, this.watching)) await this.ctx.storage.setAlarm(Date.now());
	}

	async cancel(): Promise<void> {
		if (this.container?.running) await this.container.destroy(new Error("transcode cancelled"));
	}
}
