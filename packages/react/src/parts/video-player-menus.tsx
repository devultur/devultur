"use client";

import type React from "react";
// The quality, speed and captions menus: ui-sdk menus whose radio items drive the player, so focus, arrow keys,
// typeahead and dismissal come from ui-sdk. Each renders only while it has something to offer (the quality menu
// with two renditions or more, captions with a track). Their popups open in the top layer, fullscreen included.
import {
	type VideoPlayerCaptionsMenuState,
	type VideoPlayerQualityMenuState,
	type VideoPlayerSpeedMenuState,
	videoPlayer,
} from "@devultur/primitives";
import { Menu, MenuContent, MenuItemIndicator, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@ui-sdk/react/menu";
import { type PartProps, usePart } from "@ui-sdk/react/primitive";
import { usePlayerApi } from "./player-context";

const CAPTIONS_OFF = "off";

type Choice = { value: string; label: string };

interface ChoiceMenuProps {
	label: string;
	trigger: React.ReactNode;
	choices: Choice[];
	value: string;
	onChoose: (value: string) => void;
}

function ChoiceMenu({ label, trigger, choices, value, onChoose }: ChoiceMenuProps) {
	return (
		<Menu>
			<MenuTrigger aria-label={label}>{trigger}</MenuTrigger>
			<MenuContent side="top" align="end" data-name="video-player-menu">
				<MenuRadioGroup value={value} onValueChange={(chosen) => onChoose(chosen as string)}>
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
				trigger={quality >= 0 && qualities[quality] ? `${qualities[quality].height}p` : labels.qualityAuto}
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
				trigger={`${playbackRate}x`}
				choices={rates.map((rate) => ({ value: String(rate), label: rate === 1 ? labels.speedNormal : `${rate}x` }))}
				value={String(playbackRate)}
				onChoose={(rate) => api.setPlaybackRate(Number(rate))}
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
				trigger="CC"
				choices={[
					{ value: CAPTIONS_OFF, label: labels.captionsOff },
					...captions.map((track) => ({ value: track.locale, label: track.label })),
				]}
				value={caption ?? CAPTIONS_OFF}
				onChoose={(locale) => api.setCaptions(locale === CAPTIONS_OFF ? null : locale)}
			/>
		));
	return usePart(videoPlayer, "captions-menu", {}, { ...props, children: content }, "div");
}

export { VideoPlayerCaptionsMenu, VideoPlayerQualityMenu, VideoPlayerSpeedMenu };
