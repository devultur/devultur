// @vitest-environment jsdom
import { SESSION_HEADER } from "@devultur/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { fetchCaptionCues, Transcript, type TranscriptProps, UploadZone, type UploadZoneProps } from "./index";
import { Transcript as TranscriptRoot } from "./parts/transcript";
import { UploadZone as UploadRoot } from "./parts/upload-zone";

const track = { locale: "es", label: "Español", src: "/es.vtt?v=1" };
const vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<b>Hola</b>\n\n00:00:03.000 --> 00:00:05.000\nmundo\n";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

it("shares both default components with their parts entries", () => {
	expect(Transcript).toBe(TranscriptRoot);
	expect(UploadZone).toBe(UploadRoot);
	const props: UploadZoneProps = { getUploadUrl: async () => ({ url: "/put" }) };
	render(<UploadZone {...props} />);
	expect(screen.getByRole("button", { name: "Browse files" })).toBeTruthy();
});

it("loads standalone cues, marks the current line and seeks by its start time", async () => {
	const fetch = vi.fn(async () => new Response(vtt));
	vi.stubGlobal("fetch", fetch);
	const cues = await fetchCaptionCues(track);
	expect(fetch).toHaveBeenCalledWith(track.src, { headers: undefined });
	const props: TranscriptProps = { cues, currentTime: 2, onSeek: vi.fn() };
	render(<Transcript {...props} />);
	const active = screen.getByRole("option", { selected: true });
	expect(active.textContent).toBe("0:01 Hola");
	expect(active.querySelector("b")).toBeNull();
	fireEvent.click(screen.getByRole("option", { name: "0:03 mundo" }));
	expect(props.onSeek).toHaveBeenCalledWith(3);
	expect(screen.getByRole("option", { selected: true }).textContent).toBe("0:03 mundo");
	expect(fetch).toHaveBeenCalledTimes(1);
});

it("encodes explicit caption access and reports delivery failures", async () => {
	const fetch = vi.fn(async () => new Response("", { status: 401 }));
	vi.stubGlobal("fetch", fetch);
	const request = fetchCaptionCues({ ...track, src: `${track.src}#cue` }, { token: "a&b", sessionSecret: "session" });
	await expect(request).rejects.toThrow("HTTP 401");
	expect(fetch).toHaveBeenCalledWith("/es.vtt?v=1&token=a%26b", { headers: { [SESSION_HEADER]: "session" } });
});
