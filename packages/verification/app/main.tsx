import "@ui-sdk/core/layer.css";
import "@devultur/primitives/styles.css";
import { type ReactNode, useState } from "react";
import { createRoot } from "react-dom/client";
import { createVideoPlayerController, TranscriptPanel, VideoPlayer } from "@devultur/react";
import {
	VideoPlayerControls,
	VideoPlayerFullscreen,
	VideoPlayerMute,
	VideoPlayerPlay,
	VideoPlayerSeek,
	VideoPlayerVideo,
} from "@devultur/react/video-player";
import { createAgent } from "@ui-sdk/core/agent";
import type { Fixture } from "../fixtures";
import type Manifest from "./hls";
import * as positioning from "./positioning";
import * as rows from "./rows";

declare global {
	interface Window {
		player: ReturnType<typeof createVideoPlayerController>;
		agent: ReturnType<typeof createAgent>;
		manifest: Manifest;
		hideLive: () => void;
		replaceSource: () => void;
		presses: number;
		videoFocus: number;
	}
}
const query = new URLSearchParams(location.search);
const fixture = (query.get("fixture") ?? "default") as Fixture;
const host = document.querySelector<HTMLElement>("#app")!;
if (fixture === "web") await import("@ui-sdk/core/web.css");
if (fixture === "hidden") host.style.visibility = "hidden";
if (fixture === "tab") host.style.display = "none";
window.presses = window.videoFocus = 0;
function trackFocus(target: Document) {
	target.addEventListener("mousedown", () => window.presses++);
	target.addEventListener("focusin", (event) => {
		if (event.target === target.querySelector("video")) window.videoFocus++;
	});
}
trackFocus(document);
window.agent = createAgent();
window.player = createVideoPlayerController();
const cue = fixture === "long" ? "long" : fixture === "double" || fixture === "storyboard" ? "double" : "short";
const captions = [{ locale: "es", label: "Español", src: `/${cue}.vtt` }];
const height = fixture === "fixed" ? 500 : fixture === "split" ? 180 : fixture === "drawer" ? 360.75 : undefined;
const style = height ? { height } : ["unsized", "double", "long"].includes(fixture) ? {} : { aspectRatio: "16/9" };
const clip = fixture === "classic" || fixture === "portrait" ? fixture : "wide";
const source = query.has("media") ? (fixture === "frameMetrics" ? "/v1/media/wide.webm" : `/${clip}.webm`) : undefined;
function LiveBar() {
	const [isLive, setLive] = useState(true);
	window.hideLive = () => setLive(false);
	return <>{fullLayout(isLive)}</>;
}
const { fullLayout, ...positions } = positioning;
const layouts: Partial<Record<Fixture, ReactNode>> = {
	...rows,
	...positions,
	liveBar: <LiveBar />,
	custom: (
		<>
			<VideoPlayerVideo />
			<VideoPlayerControls>
				<VideoPlayerSeek />
				<VideoPlayerPlay>Start</VideoPlayerPlay>
				<VideoPlayerMute>Quiet</VideoPlayerMute>
				<VideoPlayerFullscreen>Expand</VideoPlayerFullscreen>
			</VideoPlayerControls>
		</>
	),
};
function App() {
	const [src, setSource] = useState(fixture === "agent" ? "/mock.m3u8" : source);
	window.replaceSource = () => setSource("/classic.webm");
	if (fixture === "transcript")
		return (
			<>
				<TranscriptPanel
					captions={[{ locale: "en", label: "English", src: "/transcript.vtt" }]}
					locale="en"
					currentTime={41}
					className="panel"
				/>
				<style>{".panel{height:160px}"}</style>
				<div style={{ height: 1200 }} />
			</>
		);
	return (
		<VideoPlayer
			src={src}
			controller={window.player}
			metrics={fixture === "frameMetrics"}
			captions={captions}
			style={style}
			storyboard={fixture === "storyboard" ? `${location.origin}/storyboard.vtt` : undefined}
		>
			{layouts[fixture]}
		</VideoPlayer>
	);
}
function mount() {
	if (fixture !== "frame" && fixture !== "frameMetrics") return createRoot(host).render(<App />);
	const frame = document.createElement("iframe");
	frame.allowFullscreen = true;
	frame.width = "640";
	frame.height = "420";
	host.append(frame);
	const target = frame.contentDocument!;
	trackFocus(target);
	for (const style of document.querySelectorAll("style")) target.head.append(style.cloneNode(true));
	createRoot(target.body).render(<App />);
}
mount();
