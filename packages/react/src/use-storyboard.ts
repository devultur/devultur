"use client";

import React from "react";
import { loadStoryboard, type StoryboardCue } from "@devultur/primitives";

interface UseStoryboardOptions {
	/** Storyboard VTT URL (`buildStoryboardUrl` from `@devultur/core`). Undefined disables it. */
	src?: string;
	/** Viewer token for private media: the worker rewrites every sprite URL with it. */
	token?: string;
	/** Session secret (session binding): sprites are then fetched with the header and shown as blob URLs. */
	sessionSecret?: string;
}

/**
 * Loads a storyboard (sprite sheets + WebVTT) for seek bar hover previews. Returns no cues while loading or when
 * the storyboard is missing; a failure never affects playback.
 */
export function useStoryboard({ src, token, sessionSecret }: UseStoryboardOptions): StoryboardCue[] {
	const [cues, setCues] = React.useState<StoryboardCue[]>([]);

	React.useEffect(() => {
		setCues([]);
		if (!src) return;
		const request = new AbortController();
		let release = () => {};
		loadStoryboard(src, { token, sessionSecret, signal: request.signal })
			.then((loaded) => {
				if (request.signal.aborted) return loaded.release();
				release = loaded.release;
				setCues(loaded.cues);
			})
			// A storyboard that fails to load leaves the previews out, never playback.
			.catch(() => {});
		return () => {
			request.abort();
			release();
		};
	}, [src, token, sessionSecret]);

	return cues;
}
