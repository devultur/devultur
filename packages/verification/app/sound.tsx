import { Activity, useState } from "react";
import { flushSync } from "react-dom";
import type { VideoPlayerChangeDetails } from "@devultur/react/video-player";
import { VideoPlayer, VideoPlayerVideo, VideoPlayerVolume } from "@devultur/react/video-player";
import type { soundFixtures } from "../fixtures";

type Mode = keyof typeof soundFixtures;
declare global {
	interface Window {
		sound: {
			accept: (volume: number) => void;
			replace: () => void;
			reveal: () => void;
			changes: string[];
			muted: boolean[];
		};
	}
}

export function Sound({ mode }: { mode: Mode }) {
	const isActivity = mode === "soundActivity" || mode === "soundActivityDefault";
	const [isVisible, setVisible] = useState(true);
	const [volume, setVolume] = useState(mode === "soundNative" || isActivity ? 0.6 : 1);
	const [key, setKey] = useState(0);
	const [muted, setMuted] = useState(true);
	const [changes] = useState<string[]>([]);
	const [muteRequests] = useState<boolean[]>([]);
	const isControlled = [
		"soundActivity",
		"soundNative",
		"soundRate",
		"soundReplacement",
		"soundControlled",
		"soundRootTag",
		"soundDetachedContainer",
		"soundSource",
	].includes(mode);
	const replacesPlayer = mode === "soundRoot" || mode === "soundDetachedRoot";
	const player = window.player;
	window.sound = {
		accept: setVolume,
		replace: () => setKey((value) => value + 1),
		reveal: () => setVisible(true),
		changes,
		muted: muteRequests,
	};
	const handleVolumeChange = (level: number, details: VideoPlayerChangeDetails) => {
		changes.push(`volume:${details.source}`);
		if (isActivity)
			flushSync(() => {
				if (isControlled) setVolume(level);
				setVisible(false);
			});
		if (mode === "soundControlled" && details.source === "agent") {
			setTimeout(() => flushSync(() => setKey(1)), 0);
			setTimeout(() => setVolume(level), 20);
		}
		if (mode === "soundLimit") player.setVolume(Math.min(level, 0.2));
		if (mode === "soundReaffirm") {
			player.setMuted(true);
			player.setVolume(0.2);
		}
		if (mode === "soundCancel") details.cancel();
		if (mode === "soundRootTag") setVolume(level);
		if (mode === "soundNative") flushSync(() => setVolume(level));
		if (mode === "soundDetachedContainer") {
			document.getElementById("app")!.remove();
			setVolume(level);
		}
		if (replacesPlayer || mode === "soundSource") flushSync(() => setKey(1));
	};
	const handleMutedChange = (next: boolean, details: VideoPlayerChangeDetails) => {
		changes.push(`muted:${details.source}`);
		muteRequests.push(next);
		if (mode === "soundEcho") player.setMuted(next);
		if (replacesPlayer) setMuted(next);
	};
	const isMutedControlled = replacesPlayer || mode === "soundNative";
	const videoKey = mode === "soundNative" ? volume : mode === "soundReplacement" ? key : 0;
	const content = (
		<VideoPlayer
			controller={player}
			metrics={false}
			key={replacesPlayer ? key : 0}
			render={mode === "soundRootTag" && volume !== 1 ? <section /> : <div />}
			src={mode === "soundSource" && key ? "/mock.m3u8" : undefined}
			volume={isControlled ? volume : undefined}
			defaultVolume={isControlled ? undefined : isActivity ? 0.6 : mode === "soundLimit" ? 0.35 : 0.2}
			muted={isMutedControlled ? muted : undefined}
			defaultMuted={isMutedControlled ? undefined : true}
			onVolumeChange={handleVolumeChange}
			onMutedChange={handleMutedChange}
		>
			<VideoPlayerVideo key={videoKey} />
			<VideoPlayerVolume />
		</VideoPlayer>
	);
	return isActivity ? <Activity mode={isVisible ? "visible" : "hidden"}>{content}</Activity> : content;
}
