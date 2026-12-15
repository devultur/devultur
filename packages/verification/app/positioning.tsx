import { VideoPlayer } from "@devultur/react";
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

// A title bar 8px in from the edges, over the full controls (two rows on a phone).
const fullControls = (
	<VideoPlayerControls>
		<VideoPlayerSeek />
		<VideoPlayerPlay />
		<VideoPlayerTime />
		<VideoPlayerMute />
		<VideoPlayerVolume />
		<VideoPlayerSpeedMenu />
		<VideoPlayerCaptionsMenu />
		<VideoPlayerFullscreen />
	</VideoPlayerControls>
);
export const insetTitle = (
	<>
		<VideoPlayerVideo />
		<VideoPlayerCaption />
		<VideoPlayerBigPlay />
		<VideoPlayerControls data-name="title-bar" style={{ alignSelf: "start", margin: "8px" }}>
			<VideoPlayerPlay />
			<span>Lesson title</span>
		</VideoPlayerControls>
		{fullControls}
	</>
);

// A rail of controls down the side, before the bar in the document.
export const rail = (
	<>
		<VideoPlayerVideo />
		<VideoPlayerCaption />
		<VideoPlayerBigPlay />
		<VideoPlayerControls
			data-name="rail"
			style={{ alignSelf: "stretch", justifySelf: "end", flexDirection: "column", background: "none" }}
		>
			<VideoPlayerMute />
		</VideoPlayerControls>
		{fullControls}
	</>
);

// A seek row stacked on the buttons' row by its bottom margin, both the player's own children, in fractional sizes.
export const marginStack = (
	<>
		<VideoPlayerVideo />
		<VideoPlayerCaption />
		<VideoPlayerBigPlay />
		<VideoPlayerControls
			data-name="seek-row"
			style={{
				height: "36.4px",
				marginBottom: "76.4px",
				paddingBottom: 0,
				paddingTop: "1.5rem",
				boxSizing: "content-box",
			}}
		>
			<VideoPlayerSeek />
		</VideoPlayerControls>
		<VideoPlayerControls
			style={{ height: "76.4px", flexWrap: "nowrap", paddingTop: "0.25rem", boxSizing: "border-box" }}
		>
			<VideoPlayerPlay />
			<VideoPlayerTime />
			<VideoPlayerMute />
		</VideoPlayerControls>
	</>
);

// The same rows stacked in a wrapper of the app's own, in fractional sizes.
export const fracStack = (
	<>
		<VideoPlayerVideo />
		<VideoPlayerCaption />
		<VideoPlayerBigPlay />
		<div data-name="app-wrapper" style={{ alignSelf: "end" }}>
			<VideoPlayerControls
				data-name="seek-row"
				style={{ height: "36.4px", paddingBottom: 0, paddingTop: "1.5rem", boxSizing: "content-box" }}
			>
				<VideoPlayerSeek />
			</VideoPlayerControls>
			<VideoPlayerControls style={{ height: "76.4px", flexWrap: "nowrap", paddingTop: 0, boxSizing: "border-box" }}>
				<VideoPlayerPlay />
				<VideoPlayerTime />
				<VideoPlayerMute />
			</VideoPlayerControls>
		</div>
	</>
);

// Rows sized in rem, stacked in a wrapper of the app's own: a seek row over a row with a single button.
export const stackRem = (
	<>
		<VideoPlayerVideo />
		<VideoPlayerBigPlay />
		<div data-name="app-wrapper" style={{ alignSelf: "end" }}>
			<VideoPlayerControls data-name="seek-row">
				<VideoPlayerSeek />
			</VideoPlayerControls>
			<VideoPlayerControls style={{ paddingTop: 0 }}>
				<VideoPlayerPlay />
			</VideoPlayerControls>
		</div>
	</>
);

// An empty rail down the side, and a bar sized in rem.
export const railRem = (
	<>
		<VideoPlayerVideo />
		<VideoPlayerBigPlay />
		<VideoPlayerControls data-name="rail" style={{ alignSelf: "stretch", justifySelf: "end", width: 48 }} />
		<VideoPlayerControls style={{ paddingTop: 0 }}>
			<VideoPlayerPlay />
		</VideoPlayerControls>
	</>
);

// A bar floating 24px over the bottom edge, beside an empty rail reaching it.
export const railFloat = (
	<>
		<VideoPlayerVideo />
		<VideoPlayerBigPlay />
		<VideoPlayerControls data-name="rail" style={{ alignSelf: "stretch", justifySelf: "end", width: 48 }} />
		<VideoPlayerControls style={{ marginBottom: "24px", paddingTop: 0 }}>
			<VideoPlayerPlay />
		</VideoPlayerControls>
	</>
);

// The seek row in a positioned box of the app's own with a 4px top border, right over the buttons.
export const bordered = (
	<>
		<VideoPlayerVideo />
		<VideoPlayerBigPlay />
		<div data-name="app-wrapper" style={{ alignSelf: "end" }}>
			<div style={{ position: "relative", borderTop: "4px solid transparent" }}>
				<VideoPlayerControls data-name="seek-row" style={{ paddingBottom: 0 }}>
					<VideoPlayerSeek />
				</VideoPlayerControls>
			</div>
			<VideoPlayerControls style={{ paddingTop: 0 }}>
				<VideoPlayerPlay />
			</VideoPlayerControls>
		</div>
	</>
);

// A bar, and a drawer parked right under the player's bottom edge from a bottom-aligned 100.375px box of its own.
export const drawer = (
	<>
		<VideoPlayerVideo />
		<VideoPlayerBigPlay />
		<VideoPlayerControls>
			<VideoPlayerSeek />
			<VideoPlayerPlay />
		</VideoPlayerControls>
		<div data-name="drawer-box" style={{ alignSelf: "end", height: "100.375px", pointerEvents: "none" }}>
			<VideoPlayerControls data-name="drawer" style={{ position: "absolute", top: "100%", insetInline: 0 }}>
				<VideoPlayerMute />
			</VideoPlayerControls>
		</div>
	</>
);

// A cluster centred with a transform, its layout box resting on the bar.
export const translateCluster = (
	<>
		<VideoPlayerVideo />
		<VideoPlayerCaption />
		<VideoPlayerBigPlay />
		<VideoPlayerControls
			data-name="cluster"
			style={{
				alignSelf: "start",
				justifySelf: "center",
				top: "50%",
				translate: "0 -50%",
				background: "none",
				padding: "0.5rem",
			}}
		>
			<VideoPlayerPlay />
			<VideoPlayerMute />
		</VideoPlayerControls>
		{fullControls}
	</>
);

// Controls floating over the bottom edge.
export const floating = (
	<>
		<VideoPlayerVideo />
		<VideoPlayerCaption />
		<VideoPlayerBigPlay />
		<VideoPlayerControls style={{ margin: "0 12px 24px", borderRadius: "0.5rem" }}>
			<VideoPlayerSeek />
			<VideoPlayerPlay />
			<VideoPlayerTime />
		</VideoPlayerControls>
	</>
);

// A player inside another: the inner one has no controls.
export const nestedPlayer = (
	<>
		<VideoPlayerVideo />
		<VideoPlayer
			metrics={false}
			style={{ width: 260, height: 146, alignSelf: "start", justifySelf: "start" }}
			data-name="inner"
		>
			<VideoPlayerVideo />
			<VideoPlayerBigPlay />
		</VideoPlayer>
		<VideoPlayerControls>
			<VideoPlayerSeek />
			<VideoPlayerPlay />
		</VideoPlayerControls>
	</>
);

// The caption after the controls, both the root's own.
export const captionLast = (
	<>
		<VideoPlayerVideo />
		<VideoPlayerControls>
			<VideoPlayerSeek />
			<VideoPlayerPlay />
			<VideoPlayerTime />
		</VideoPlayerControls>
		<VideoPlayerCaption />
	</>
);

// Only the caption in a wrapper of the app's own, the controls beside it.
export const wrapCaption = (
	<>
		<VideoPlayerVideo />
		<div data-name="app-wrapper" style={{ alignSelf: "end" }}>
			<VideoPlayerCaption />
		</div>
		<VideoPlayerControls>
			<VideoPlayerSeek />
			<VideoPlayerPlay />
			<VideoPlayerTime />
		</VideoPlayerControls>
	</>
);

// Click-to-pause turned off by the app.
export const noClickPause = (
	<>
		<VideoPlayerVideo onClick={(event) => event.preventDefault()} />
		<VideoPlayerControls>
			<VideoPlayerSeek />
			<VideoPlayerPlay />
			<VideoPlayerTime />
		</VideoPlayerControls>
	</>
);

export function fullLayout(isLive: boolean) {
	return (
		<>
			<VideoPlayerVideo />
			<VideoPlayerCaption />
			<VideoPlayerBigPlay />
			<div data-name="app-wrapper" style={{ alignSelf: "end" }}>
				{isLive && <VideoPlayerControls style={{ padding: "0.5rem" }}>Live</VideoPlayerControls>}
				{fullControls}
			</div>
		</>
	);
}
