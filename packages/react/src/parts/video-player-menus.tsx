"use client";

import type React from "react";
// The quality, speed and captions menus: ui-sdk menus whose radio items drive the player, so focus, arrow keys,
// typeahead and dismissal come from ui-sdk. Each renders only while it has something to offer (the quality menu
// with two renditions or more, captions with a track). Their popups open in the top layer, fullscreen included.
import {
	type VideoPlayerCaptionsMenuState,
	type VideoPlayerChangeOptions,
	type VideoPlayerQualityMenuState,
	type VideoPlayerSpeedMenuState,
	videoPlayer,
} from "@devultur/primitives";
import { Menu, MenuContent, MenuItemIndicator, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@ui-sdk/react/menu";
import { type PartProps, usePart } from "@ui-sdk/react/primitive";
import { usePlayerApi } from "./player-context";

const CAPTIONS_OFF = "off";

// The captions button's look: an icon, so its name ("Captions: Off") is the only text it has.
function CaptionsIcon() {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 24 24"
			width="20"
			height="20"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
		>
			<rect x="3" y="5" width="18" height="14" rx="2" />
			<path d="M10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3" strokeLinecap="round" />
		</svg>
	);
}

/** A menu item; `short` is how the button shows it when it's the current choice (`1x` for "Normal"). */
type Choice = { value: string; label: string; short?: string };

interface ChoiceMenuProps {
	label: string;
	/** What the button shows; the current choice unless given. */
	trigger?: React.ReactNode;
	choices: Choice[];
	value: string;
	/** How the current value shows when it isn't among the choices. */
	format?: (value: string) => string;
	/** With why, for the player's `on<Key>Change`. */
	onChoose: (value: string, change: VideoPlayerChangeOptions) => void;
}

// The button's name says the menu and its current choice ("Playback speed: 1.5x"), so a screen reader announces both.
function ChoiceMenu({ label, trigger, choices, value, format = (raw) => raw, onChoose }: ChoiceMenuProps) {
	const chosen = choices.find((choice) => choice.value === value);
	const current = chosen?.short ?? chosen?.label ?? format(value);
	return (
		<Menu>
			<MenuTrigger aria-label={`${label}: ${current}`}>{trigger ?? current}</MenuTrigger>
			<MenuContent side="top" align="end" data-name="video-player-menu">
				<MenuRadioGroup
					value={value}
					onValueChange={(picked, { reason, event }) => onChoose(picked as string, { reason, event })}
				>
					{choices.map((choice) => (
						<MenuRadioItem key={choice.value} value={choice.value} closeOnSelect>
							<MenuItemIndicator />
							{choice.label}
						</MenuRadioItem>
					))}
				</MenuRadioGroup>
			</MenuContent>
		</Menu>
	);
}

/** Picks a rendition of an HLS source, or automatic. Shown with two renditions or more. */
function VideoPlayerQualityMenu({ children, ...props }: PartProps<"div", VideoPlayerQualityMenuState>) {
	const api = usePlayerApi("VideoPlayerQualityMenu");
	const content =
		children ??
		(({ qualities, quality, labels }: VideoPlayerQualityMenuState) => (
			<ChoiceMenu
				label={labels.quality}
				choices={[
					{ value: "-1", label: labels.qualityAuto },
					...qualities.map((level, index) => ({ value: String(index), label: `${level.height}p` })),
				]}
				value={String(quality)}
				onChoose={(level) => api.setQuality(Number(level))}
			/>
		));
	return usePart(videoPlayer, "quality-menu", {}, { ...props, children: content }, "div");
}

/** Picks the playback speed among the player's `playbackRates`. */
function VideoPlayerSpeedMenu({ children, ...props }: PartProps<"div", VideoPlayerSpeedMenuState>) {
	const api = usePlayerApi("VideoPlayerSpeedMenu");
	const content =
		children ??
		(({ rates, playbackRate, labels }: VideoPlayerSpeedMenuState) => (
			<ChoiceMenu
				label={labels.speed}
				choices={rates.map((rate) => ({
					value: String(rate),
					label: rate === 1 ? labels.speedNormal : `${rate}x`,
					short: `${rate}x`,
				}))}
				value={String(playbackRate)}
				format={(rate) => `${rate}x`}
				onChoose={(rate, change) => api.setPlaybackRate(Number(rate), change)}
			/>
		));
	return usePart(videoPlayer, "speed-menu", {}, { ...props, children: content }, "div");
}

/** Picks the captions' language, or hides them. Shown when the player has caption tracks. */
function VideoPlayerCaptionsMenu({ children, ...props }: PartProps<"div", VideoPlayerCaptionsMenuState>) {
	const api = usePlayerApi("VideoPlayerCaptionsMenu");
	const content =
		children ??
		(({ captions, caption, labels }: VideoPlayerCaptionsMenuState) => (
			<ChoiceMenu
				label={labels.captions}
				trigger={<CaptionsIcon />}
				choices={[
					{ value: CAPTIONS_OFF, label: labels.captionsOff },
					...captions.map((track) => ({ value: track.locale, label: track.label })),
				]}
				value={caption ?? CAPTIONS_OFF}
				onChoose={(locale, change) => api.setCaptions(locale === CAPTIONS_OFF ? null : locale, change)}
			/>
		));
	return usePart(videoPlayer, "captions-menu", {}, { ...props, children: content }, "div");
}

export { VideoPlayerCaptionsMenu, VideoPlayerQualityMenu, VideoPlayerSpeedMenu };
