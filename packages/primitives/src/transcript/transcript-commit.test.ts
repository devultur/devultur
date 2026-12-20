// @vitest-environment jsdom
import { mount } from "@ui-sdk/core/testing";
import { afterEach, expect, it, vi } from "vitest";
import { stubMediaPlayback } from "../video-player/jsdom-media";
import { createVideoPlayerController, videoPlayer } from "../video-player/video-player";
import { transcript } from "./transcript";

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

it("defers focus until the adapter confirms the new locale even when both locales share cues", async () => {
	stubMediaPlayback();
	vi.stubGlobal(
		"fetch",
		async () => new Response("WEBVTT\n\n00:00.000 --> 00:02.000\nOne\n\n00:02.000 --> 00:04.000\nTwo\n"),
	);
	const player = createVideoPlayerController();
	const captions = ["es", "en"].map((locale) => ({ locale, label: locale, src: "/shared.vtt" }));
	const video = mount(
		videoPlayer,
		{ src: "/lesson.mp4", controller: player, captions, defaultCaption: "es" },
		'<root><video as="video"></video></root>',
	);
	const lines = mount(transcript, { player }, '<root><cue value="0"></cue><cue value="1"></cue></root>');
	const { waitForRender, linesRendered } = lines.api.internal;
	const stop = waitForRender();
	try {
		await lines.settle();
		const { cues } = lines.state;
		linesRendered(cues, "es");
		const second = lines.part("cue", "1") as HTMLElement;
		second.focus();
		player.setCaption("en");
		await lines.settle();
		expect(lines.state.locale).toBe("en");
		expect(lines.state.cues).toBe(cues);
		expect(document.activeElement).toBe(lines.root);
		linesRendered(cues, "es");
		expect(document.activeElement).toBe(lines.root);
		linesRendered(cues, "en");
		await lines.settle();
		expect(document.activeElement).toBe(second);
		expect(second.tabIndex).toBe(0);
	} finally {
		stop();
		lines.unmount();
		video.unmount();
	}
});
