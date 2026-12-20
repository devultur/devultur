// @vitest-environment jsdom
// The root TranscriptPanel brings its own look, which the all-in-one player used to inject for it.

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TranscriptPanel } from "./transcript-panel";

const VTT = "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHola\n\n00:00:03.000 --> 00:00:05.000\nmundo\n";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	document.getElementById("dvltr-transcript-panel-styles")?.remove();
});

describe("TranscriptPanel", () => {
	it("injects its look once: a box that scrolls itself, with its lines as plain rows", async () => {
		vi.stubGlobal("fetch", async () => new Response(VTT, { status: 200 }));
		const captions = [{ locale: "es", label: "Español", src: "https://cdn.example.com/es.vtt" }];
		render(
			<>
				<TranscriptPanel captions={captions} locale="es" currentTime={2} />
				<TranscriptPanel captions={captions} locale="es" currentTime={2} />
			</>,
		);

		await screen.findAllByText("Hola");
		const styles = document.querySelectorAll("#dvltr-transcript-panel-styles");
		expect(styles).toHaveLength(1);
		expect(styles[0]?.textContent).toMatch(/\[data-dvltr-transcript\] \{\s*overflow-y: auto;/);
		expect(styles[0]?.textContent).toContain("[data-dvltr-transcript-cue][data-active]");
	});

	it("injects it in its own document when it's rendered into a frame", () => {
		const frame = document.createElement("iframe");
		document.body.append(frame);
		const page = frame.contentDocument as Document;
		render(<TranscriptPanel locale="es" currentTime={0} />, { container: page.body });
		expect(page.querySelectorAll("#dvltr-transcript-panel-styles")).toHaveLength(1);
		expect(document.querySelector("#dvltr-transcript-panel-styles")).toBeNull();
		frame.remove();
	});
});
