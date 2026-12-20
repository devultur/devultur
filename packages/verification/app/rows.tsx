import {
	VideoPlayerBigPlay,
	VideoPlayerCaption,
	VideoPlayerCaptionsMenu,
	VideoPlayerControls,
	VideoPlayerFullscreen,
	VideoPlayerMute,
	VideoPlayerPlay,
	VideoPlayerSeek,
	VideoPlayerSpeedMenu,
	VideoPlayerTime,
	VideoPlayerVideo,
	VideoPlayerVolume,
} from "@devultur/react/video-player";
// A layout of the app's own, with the big play button wrapped in an element of its own.
export const nested = (
	<>
		<VideoPlayerVideo />
		<div data-name="app-wrapper" style={{ display: "grid", placeItems: "center" }}>
			<VideoPlayerBigPlay />
		</div>
		<VideoPlayerControls>
			<VideoPlayerSeek />
			<VideoPlayerPlay />
			<VideoPlayerTime />
		</VideoPlayerControls>
	</>
);

// The caption grouped with the controls in a wrapper of the app's own.
export const wrapped = (
	<>
		<VideoPlayerVideo />
		<div data-name="app-wrapper" style={{ alignSelf: "end" }}>
			<VideoPlayerCaption />
			<VideoPlayerControls>
				<VideoPlayerSeek />
				<VideoPlayerPlay />
				<VideoPlayerTime />
			</VideoPlayerControls>
		</div>
	</>
);

// The caption grouped with every control in a wrapper of the app's own.
export const wrappedFull = (
	<>
		<VideoPlayerVideo />
		<div data-name="app-wrapper" style={{ alignSelf: "end" }}>
			<VideoPlayerCaption />
			<VideoPlayerControls>
				<VideoPlayerSeek />
				<VideoPlayerPlay />
				<VideoPlayerTime />
				<VideoPlayerMute />
				<VideoPlayerVolume />
				<span data-name="video-player-spacer" />
				<VideoPlayerSpeedMenu />
				<VideoPlayerCaptionsMenu />
				<VideoPlayerFullscreen />
			</VideoPlayerControls>
		</div>
	</>
);

// The caption, a title row of the app's own, then the controls, in a wrapper.
export const wrappedTitle = (
	<>
		<VideoPlayerVideo />
		<div data-name="app-wrapper" style={{ alignSelf: "end" }}>
			<VideoPlayerCaption />
			<div data-name="app-title" style={{ padding: "0.25rem 0.75rem" }}>
				Lesson 3: the transcode ladder
			</div>
			<VideoPlayerControls>
				<VideoPlayerSeek />
				<VideoPlayerPlay />
				<VideoPlayerTime />
			</VideoPlayerControls>
		</div>
	</>
);

// A title bar of controls along the top, and the controls at the bottom.
export const twoControls = (
	<>
		<VideoPlayerVideo />
		<VideoPlayerCaption />
		<VideoPlayerBigPlay />
		<VideoPlayerControls style={{ alignSelf: "start", background: "none", padding: "0.5rem" }}>
			<VideoPlayerFullscreen />
		</VideoPlayerControls>
		<VideoPlayerControls>
			<VideoPlayerSeek />
			<VideoPlayerPlay />
			<VideoPlayerTime />
		</VideoPlayerControls>
	</>
);

// The bottom controls first, then a title bar of controls along the top.
export const twoControlsReversed = (
	<>
		<VideoPlayerVideo />
		<VideoPlayerCaption />
		<VideoPlayerBigPlay />
		<VideoPlayerControls>
			<VideoPlayerSeek />
			<VideoPlayerPlay />
			<VideoPlayerTime />
		</VideoPlayerControls>
		<VideoPlayerControls id={"title-bar"} style={{ alignSelf: "start", background: "none", padding: "0.5rem" }}>
			<VideoPlayerFullscreen />
		</VideoPlayerControls>
	</>
);

// A cluster of controls over the middle, and the controls at the bottom.
export const centerCluster = (
	<>
		<VideoPlayerVideo />
		<VideoPlayerCaption />
		<VideoPlayerControls style={{ alignSelf: "center", justifySelf: "center", background: "none", padding: "0.5rem" }}>
			<VideoPlayerPlay />
		</VideoPlayerControls>
		<VideoPlayerControls>
			<VideoPlayerSeek />
			<VideoPlayerPlay />
			<VideoPlayerTime />
		</VideoPlayerControls>
	</>
);

// A seek row over a row of buttons, two groups padded to look like one bar.
export const stacked = (
	<>
		<VideoPlayerVideo />
		<VideoPlayerCaption />
		<VideoPlayerBigPlay />
		<div data-name="app-wrapper" style={{ alignSelf: "end" }}>
			<VideoPlayerControls style={{ paddingBottom: 0 }}>
				<VideoPlayerSeek />
			</VideoPlayerControls>
			<VideoPlayerControls style={{ paddingTop: "0.25rem", background: "oklch(0 0 0 / 0.55)" }}>
				<VideoPlayerPlay />
				<VideoPlayerTime />
			</VideoPlayerControls>
		</div>
	</>
);

// The default controls split in two: a seek row over a group of every button, in a wrapper of the app's own.
export const split = (
	<>
		<VideoPlayerVideo />
		<VideoPlayerCaption />
		<VideoPlayerBigPlay />
		<div data-name="app-wrapper" style={{ alignSelf: "end" }}>
			<VideoPlayerControls style={{ paddingBottom: 0 }}>
				<VideoPlayerSeek />
			</VideoPlayerControls>
			<VideoPlayerControls style={{ paddingTop: "0.25rem", background: "oklch(0 0 0 / 0.55)", flexWrap: "wrap" }}>
				<VideoPlayerPlay />
				<VideoPlayerTime />
				<VideoPlayerMute />
				<VideoPlayerVolume />
				<VideoPlayerSpeedMenu />
				<VideoPlayerCaptionsMenu />
				<VideoPlayerFullscreen />
			</VideoPlayerControls>
		</div>
	</>
);

export const beside = (
	<>
		<VideoPlayerVideo />
		<VideoPlayerBigPlay />
		<div
			data-name="app-wrapper"
			style={{ alignSelf: "end", height: 240, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}
		>
			<VideoPlayerControls>
				<VideoPlayerSeek />
				<VideoPlayerPlay />
				<VideoPlayerMute />
			</VideoPlayerControls>
			<p data-name="note" style={{ margin: 0, height: 24, flexShrink: 0, overflow: "hidden" }}>
				A note
			</p>
		</div>
	</>
);
