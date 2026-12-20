// @vitest-environment jsdom

import { defaultVideoPlayerLabels, VideoPlayer, type VideoPlayerLabels } from "@devultur/react";
import { VideoPlayerControls, VideoPlayerMute, VideoPlayerVideo } from "@devultur/react/video-player";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it } from "vitest";
import { videoPlayerLabels as spanishLabels } from "./locales/es";
import { videoPlayerLabels as formalSpanishLabels } from "./locales/es-formal";

const SRC = "https://media.example/v1/media/public/video/v1/video.mp4";
const captions = [{ locale: "es", label: "Español", src: "https://media.example/captions/es.vtt" }];

beforeEach(() => {
	// jsdom has no media loading, nor scrolling: menus scroll their highlighted item into view.
	HTMLMediaElement.prototype.load = () => {};
	Element.prototype.scrollIntoView = () => {};
});

afterEach(cleanup);

function renderPlayer(labels?: Partial<VideoPlayerLabels>) {
	return render(<VideoPlayer src={SRC} captions={captions} metrics={false} labels={labels} />);
}

// jsdom has no popover API: it takes an open menu's items for hidden.
async function openMenu(name: string) {
	await act(async () => fireEvent.click(screen.getByRole("button", { name })));
	return (item: string) => screen.findByRole("menuitemradio", { name: item, hidden: true });
}

describe("<VideoPlayer labels>", () => {
	it("names the player and its controls in English by default", () => {
		renderPlayer();

		expect(screen.getByRole("group", { name: "Video player" })).toBeTruthy();
		expect(screen.getByRole("group", { name: "Video controls" })).toBeTruthy();
		// The big play button over the video is hidden from screen readers: the controls' own is the one named.
		expect(screen.getAllByRole("button", { name: "Play" })).toHaveLength(1);
		expect(screen.getByRole("slider", { name: "Seek" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Mute" })).toBeTruthy();
		expect(screen.getByRole("slider", { name: "Volume" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Playback speed: 1x" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Captions: Off" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Fullscreen" })).toBeTruthy();
	});

	it("shows the Spanish strings from locales/es", async () => {
		renderPlayer(spanishLabels);

		expect(screen.getByRole("group", { name: "Reproductor de video" })).toBeTruthy();
		expect(screen.getByRole("group", { name: "Controles del video" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Reproducir" })).toBeTruthy();
		expect(screen.getByRole("slider", { name: "Posición del video" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Silenciar" })).toBeTruthy();
		expect(screen.getByRole("slider", { name: "Volumen" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Pantalla completa" })).toBeTruthy();

		const captionsItem = await openMenu("Subtítulos: Desactivados");
		expect(await captionsItem("Desactivados")).toBeTruthy();
		expect(await captionsItem("Español")).toBeTruthy();
		const speedItem = await openMenu("Velocidad de reproducción: 1x");
		expect(await speedItem("Normal")).toBeTruthy();
	});

	it("keeps the defaults for the strings it isn't given", () => {
		renderPlayer({ play: "Reproducir", volume: undefined });

		expect(screen.getByRole("button", { name: "Reproducir" })).toBeTruthy();
		expect(screen.getByRole("slider", { name: "Volume" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Captions: Off" })).toBeTruthy();
	});

	it("labels the parts of a layout of your own", () => {
		render(
			<VideoPlayer src={SRC} metrics={false} labels={spanishLabels}>
				<VideoPlayerVideo />
				<VideoPlayerControls>
					<VideoPlayerMute />
				</VideoPlayerControls>
			</VideoPlayer>,
		);

		expect(screen.getByRole("group", { name: "Controles del video" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Silenciar" })).toBeTruthy();
	});

	it("has every string in both Spanish locales", () => {
		const names = Object.keys(defaultVideoPlayerLabels).sort();
		expect(Object.keys(spanishLabels).sort()).toEqual(names);
		expect(Object.keys(formalSpanishLabels).sort()).toEqual(names);
		expectTypeOf(spanishLabels).toEqualTypeOf<VideoPlayerLabels>();
		expectTypeOf<React.ComponentProps<typeof VideoPlayer>["labels"]>().toEqualTypeOf<
			Partial<VideoPlayerLabels> | undefined
		>();
	});
});
