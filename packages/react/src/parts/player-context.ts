"use client";

import React from "react";
// The player's api for its parts that render ui-sdk components (sliders, menus) and call it from their handlers.
import type { VideoPlayerApi } from "@devultur/primitives";

export const PlayerApi = React.createContext<VideoPlayerApi | null>(null);

export function usePlayerApi(part: string): VideoPlayerApi {
	const api = React.useContext(PlayerApi);
	if (!api) throw new Error(`<${part}> goes inside <VideoPlayer>.`);
	return api;
}
