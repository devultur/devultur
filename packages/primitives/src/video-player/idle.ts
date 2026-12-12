// The controls' idle state: while playing, they hide a while after the pointer last moved, or at once when it leaves.
import type { PrimitiveContext } from "@ui-sdk/core";
import type { VideoPlayerOptions, VideoPlayerState } from "./state";

type Store = PrimitiveContext<VideoPlayerOptions, VideoPlayerState, string>["store"];

/** Controls hide after this long without movement, while playing. */
export const IDLE_TIMEOUT_MS = 3000;

export function createIdleTimer(store: Store) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const stop = () => {
		clearTimeout(timer);
		timer = undefined;
	};
	return {
		stop,
		/** Something moved over or inside the player: show the controls, and hide them again later if playing. */
		wake: () => {
			stop();
			if (store.get().idle) store.set({ idle: false });
			if (!store.get().playing) return;
			timer = setTimeout(() => {
				if (store.get().playing) store.set({ idle: true });
			}, IDLE_TIMEOUT_MS);
		},
		/** The pointer left: while playing, hide them now. */
		sleep: () => {
			stop();
			if (store.get().playing) store.set({ idle: true });
		},
	};
}
