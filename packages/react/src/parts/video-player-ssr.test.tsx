// @vitest-environment node
// The player rendered on the server, where there's no DOM: no window, document or media element during render.

import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { VideoPlayer } from "../index";

describe("the video player on the server", () => {
	it("renders its own layout without touching the DOM", () => {
		const html = renderToString(
			<VideoPlayer
				src="https://cdn.example.com/v1/media/video/a/hls/playlist.m3u8"
				captions={[{ locale: "es", label: "Español", src: "https://cdn.example.com/es.vtt" }]}
				defaultCaption="es"
				initialTime={30}
			/>,
		);

		expect(typeof document).toBe("undefined");
		expect(html).toContain('data-slot="video-player-controls"');
		expect(html).toContain('data-slot="video-player-big-play"');
		expect(html).toContain('aria-label="Captions: Off"');
	});
});
