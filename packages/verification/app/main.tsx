import { isDecisionFixture } from "../crop-decision-fixtures";
import { isFinalFixture } from "../crop-final-fixtures";
import { isSeriesFixture } from "../crop-series-fixtures";
import { isSessionFixture } from "../crop-session-fixtures";
import { Decision } from "./crop-decision";
import { FinalGesture } from "./crop-final";
import { earlierListeners, Series } from "./crop-series";
import { Session, SourceChange } from "./crop-session";
import "@ui-sdk/core/layer.css";
import "@devultur/primitives/styles.css";
import { type ReactNode, useState } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { createVideoPlayerController, VideoPlayer } from "@devultur/react";
import { createAgent } from "@devultur/react/agent";
import {
	VideoPlayerControls,
	VideoPlayerFullscreen,
	VideoPlayerMute,
	VideoPlayerPlay,
	VideoPlayerSeek,
	VideoPlayerVideo,
} from "@devultur/react/video-player";
import type { Fixture } from "../fixtures";
import { isOwnerFixture, soundFixtures } from "../fixtures";
import { GestureLifecycle } from "./crop-lifecycle";
import { CropOwner } from "./crop-owner";
import { CropPropagation } from "./crop-propagation";
import { RenderInputs } from "./crop-render";
import { ownerTheme } from "./crop-theme";
import {
	AlternativeSelection,
	CancelSelection,
	CropPhoto,
	CustomHandles,
	ReplacementMinimum,
	UploadPhoto,
} from "./cropper";
import type Manifest from "./hls";
import {
	FocusTracks,
	LinkedTracks,
	Panel,
	ReadingPanel,
	ReplacedPlayer,
	ShorterTrack,
	TrackLifecycle,
	Uploads,
} from "./media";
import * as positioning from "./positioning";
import * as rows from "./rows";
import { Sound } from "./sound";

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
if (fixture === "cropStepped") host.style.setProperty("--dvltr-crop-max-height", "680px");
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
function SeekPortal() {
	const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
	return (
		<>
			<VideoPlayerVideo />
			<iframe title="Player controls" ref={setFrame} />
			{frame?.contentDocument && createPortal(<VideoPlayerSeek />, frame.contentDocument.body)}
		</>
	);
}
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
	seekPortal: <SeekPortal />,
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

import { StepBatch } from "./step-batch";
import { StepOrder } from "./step-order";

function App() {
	const [src, setSource] = useState(
		fixture === "frameClock" ? "/v1/media/test.m3u8" : fixture === "agent" ? "/mock.m3u8" : source,
	);
	window.replaceSource = () => setSource("/classic.webm");
	if (Object.hasOwn(soundFixtures, fixture)) return <Sound mode={fixture as keyof typeof soundFixtures} />;
	if (fixture === "transcript" || fixture === "frameTranscript") return <Panel />;
	if (
		fixture === "cropBox" ||
		fixture === "cropFrame" ||
		fixture === "cropReject" ||
		fixture === "cropTurn" ||
		fixture === "cropTurnOdd" ||
		fixture === "cropRestoreFree" ||
		fixture === "cropTurnWide" ||
		fixture === "cropTurnFree" ||
		fixture === "cropControlled" ||
		fixture === "cropInitial"
	)
		return <CropPhoto fixture={fixture} />;
	if (
		fixture === "cropRenderRow" ||
		fixture === "cropRenderChild" ||
		fixture === "cropReadThenEdit" ||
		fixture === "cropReadHandle" ||
		fixture === "cropReadCapture"
	)
		return <RenderInputs fixture={fixture} />;
	if (isSessionFixture(fixture))
		return fixture.includes("DuringLoad") ? <SourceChange fixture={fixture} /> : <Session fixture={fixture} />;
	if (isSeriesFixture(fixture)) return <Series fixture={fixture} />;
	if (isDecisionFixture(fixture)) return <Decision fixture={fixture} />;
	if (isFinalFixture(fixture)) return <FinalGesture fixture={fixture} />;
	if (isOwnerFixture(fixture)) return ownerTheme(fixture, <CropOwner fixture={fixture} />);
	if (
		fixture === "cropAncestorUnmountedHandle" ||
		fixture === "cropRenderUnmountedHandle" ||
		fixture === "cropViewportUnmountedHandle" ||
		fixture === "cropCaptureCloseWithBubble" ||
		fixture === "cropStoppedRelease" ||
		fixture === "cropOpenRelease" ||
		fixture === "cropStoppedOpen" ||
		fixture === "cropCaptureRelease" ||
		fixture === "cropUnmountedHandle" ||
		fixture === "cropPhotoOnRelease" ||
		fixture === "cropReplacedPhoto" ||
		fixture === "cropReplacedRoot"
	)
		return <CropPropagation fixture={fixture} />;
	if (
		fixture === "cropRenderPress" ||
		fixture === "cropSdkPress" ||
		fixture === "cropSdkRenderPress" ||
		fixture === "cropSdkAncestorPress" ||
		fixture === "cropHandleAncestorParallel" ||
		fixture === "cropSmallerOrigin" ||
		fixture === "cropRejectOnce" ||
		fixture === "cropPressCapture" ||
		fixture === "cropPressHandler" ||
		fixture === "cropAncestorOwner" ||
		fixture === "cropRenderOwner" ||
		fixture === "cropLateOwner" ||
		fixture === "cropHandoffOwner" ||
		fixture === "cropBatchedOwner" ||
		fixture === "cropDelayedRoot" ||
		fixture === "cropDuringRelease" ||
		fixture === "cropControlledRestore" ||
		fixture === "cropOuterClose" ||
		fixture === "cropCloseOnRelease" ||
		fixture === "cropPendingSave" ||
		fixture === "cropReleaseControlled" ||
		fixture === "cropRelease" ||
		fixture === "cropRootRender" ||
		fixture === "cropOwnerPress" ||
		fixture === "cropUnmount" ||
		fixture === "cropFrozenUnmount" ||
		fixture === "cropSdkHandle" ||
		fixture === "cropSdkSelection"
	)
		return <GestureLifecycle fixture={fixture} />;
	if (fixture === "cropCustomHandles") return <CustomHandles />;
	if (
		fixture === "cropPinned" ||
		fixture === "cropEdges" ||
		fixture === "cropMinimum" ||
		fixture === "cropShort" ||
		fixture === "cropRejectOrigin" ||
		fixture === "cropSaved" ||
		fixture === "cropStepped" ||
		fixture === "cropFrozen" ||
		fixture === "cropHalfPixel" ||
		fixture === "cropRounded"
	)
		return <ReplacementMinimum fixture={fixture} />;
	if (fixture === "cropAlternative") return <AlternativeSelection />;
	if (fixture === "cropCancelled") return <CancelSelection />;
	if (fixture === "cropUpload") return <UploadPhoto />;
	if (fixture === "stepBatch") return <StepBatch />;
	if (fixture === "stepBox" || fixture === "stepFrame")
		return <StepOrder mode={fixture === "stepBox" ? "box" : "frame"} />;
	if (fixture === "uploads") return <Uploads />;
	if (fixture === "linkedTracks") return <LinkedTracks source={source} />;
	if (fixture === "trackLifecycle") return <TrackLifecycle source={source} />;
	if (fixture === "shorterTrack") return <ShorterTrack source={source} />;
	if (fixture === "focusTracks") return <FocusTracks source={source} />;
	if (fixture === "keyedTracks") return <FocusTracks source={source} keyBy="start" />;
	if (fixture === "localeTracks") return <FocusTracks source={source} keyBy="locale" sharedFile />;
	if (fixture === "sharedTracks") return <FocusTracks source={source} sharedFile />;
	if (fixture === "readingPanel") return <ReadingPanel />;
	if (fixture === "replacedPlayer") return <ReplacedPlayer source={source} />;
	return (
		<VideoPlayer
			src={src}
			controller={window.player}
			metrics={fixture === "frameMetrics" || fixture === "frameClock"}
			captions={captions}
			style={style}
			storyboard={fixture === "storyboard" ? `${location.origin}/storyboard.vtt` : undefined}
		>
			{layouts[fixture]}
		</VideoPlayer>
	);
}
function mount() {
	if (isSeriesFixture(fixture)) earlierListeners(fixture);
	if (fixture === "shadow" || fixture.startsWith("cropSessionOrderShadow")) {
		const shadow = host.attachShadow({ mode: "open" });
		const mountPoint = document.createElement("div");
		for (const style of document.querySelectorAll("style")) shadow.append(style.cloneNode(true));
		shadow.append(mountPoint);
		return createRoot(mountPoint).render(<App />);
	}
	if (!["frame", "frameMetrics", "frameClock", "frameTranscript"].includes(fixture))
		return createRoot(host).render(<App />);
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
