// The default layout's icons: drawn with the text color, and hidden from screen readers, since each button is named
// from the player's labels ("Play", "Mute"…).
import type React from "react";

function Icon({ children }: { children: React.ReactNode }) {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 24 24"
			width="20"
			height="20"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			{children}
		</svg>
	);
}

export function PlayIcon() {
	return (
		<Icon>
			<path d="M7 5v14l11-7z" fill="currentColor" />
		</Icon>
	);
}

export function PauseIcon() {
	return (
		<Icon>
			<path d="M8.5 5v14M15.5 5v14" strokeWidth="3" />
		</Icon>
	);
}

const speaker = <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor" />;

export function VolumeIcon() {
	return (
		<Icon>
			{speaker}
			<path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18.5 7a7 7 0 0 1 0 10" />
		</Icon>
	);
}

export function MutedIcon() {
	return (
		<Icon>
			{speaker}
			<path d="M16 9.5l5 5M21 9.5l-5 5" />
		</Icon>
	);
}

export function ExpandIcon() {
	return (
		<Icon>
			<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
		</Icon>
	);
}

export function ShrinkIcon() {
	return (
		<Icon>
			<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5" />
		</Icon>
	);
}

export function CaptionsIcon() {
	return (
		<Icon>
			<rect x="3" y="5" width="18" height="14" rx="2" />
			<path d="M10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3" />
		</Icon>
	);
}
