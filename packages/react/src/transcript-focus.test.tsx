// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createVideoPlayerController, Transcript, VideoPlayer } from "./index";
import { TranscriptCue } from "./parts/transcript";
import { VideoPlayerVideo } from "./parts/video-player";

const spanish = { locale: "es", label: "ES", src: "/es.vtt" };
const english = { locale: "en", label: "EN", src: "/en.vtt" };
function track(count: number, label = "Line") {
	const lines = Array.from(
		{ length: count },
		(_, index) => `00:00:0${index}.000 --> 00:00:0${index + 1}.000\n${label} ${index + 1}`,
	);
	return new Response(`WEBVTT\n\n${lines.join("\n\n")}`);
}

beforeEach(() => {
	vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

it.each(["append", "edit"])("respects manual scrolling when a live transcript receives an %s", async (change) => {
	const cues = Array.from({ length: 20 }, (_, index) => ({ start: index, end: index + 1, text: `Line ${index + 1}` }));
	const view = render(<Transcript cues={cues} currentTime={3} />);
	await act(settle);
	const panel = screen.getByRole("listbox");
	const fourth = screen.getAllByRole("option")[3]!;
	act(() => fourth.focus());
	fireEvent.wheel(panel, { deltaY: 320 });
	panel.scrollTop = 320;
	vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 260, 160));
	vi.spyOn(fourth, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 96 - panel.scrollTop, 260, 32));
	Object.defineProperty(panel, "scrollTo", {
		value: ({ top }: { top: number }) => {
			panel.scrollTop = top;
		},
	});
	const updated = [...cues];
	if (change === "append") updated.push({ start: 20, end: 21, text: "Line 21" });
	else updated[19] = { start: 19, end: 20, text: "Corrected" };
	view.rerender(<Transcript cues={updated} currentTime={3} />);
	await act(settle);
	expect(document.activeElement).toBe(fourth);
	expect(panel.scrollTop).toBe(320);
});

it.each([false, true])("restores focus after reconnecting unless the viewer has left (%s)", async (leave) => {
	const player = createVideoPlayerController();
	let release = () => {};
	const waiting = new Promise<Response>((resolve) => {
		release = () => resolve(track(1));
	});
	vi.stubGlobal("fetch", async (url: string) =>
		url === "/pending.vtt" ? waiting : track(url === english.src ? 3 : 5),
	);
	const page = (src?: string) => (
		<>
			{src && (
				<VideoPlayer src="/lesson.mp4" controller={player} captions={[{ ...spanish, src }]}>
					<VideoPlayerVideo />
				</VideoPlayer>
			)}
			<Transcript player={player} />
			<button type="button">Next</button>
		</>
	);
	const view = render(page(spanish.src));
	await act(settle);
	act(() => screen.getAllByRole("option")[4]!.focus());
	view.rerender(page("/pending.vtt"));
	await act(settle);
	view.rerender(page());
	await act(settle);
	expect(document.activeElement).toBe(screen.getByRole("listbox"));
	const next = screen.getByRole("button", { name: "Next" });
	if (leave) act(() => next.focus());
	view.rerender(page(english.src));
	await act(settle);
	await act(release);
	await act(settle);
	const lines = screen.getAllByRole("option");
	expect(lines).toHaveLength(3);
	if (leave) {
		expect(document.activeElement).toBe(next);
		return;
	}
	expect(document.activeElement).toBe(lines[2]);
	expect(lines.map((line) => line.tabIndex)).toEqual([-1, -1, 0]);
	fireEvent.keyDown(lines[2]!, { key: "ArrowUp" });
	await act(settle);
	expect(document.activeElement).toBe(lines[1]);
});

it.each([false, true])("retains focus on a preloaded track with reused buttons (same text %s)", async (sameText) => {
	const player = createVideoPlayerController();
	const fetch = vi.fn(async (url: string) =>
		track(5, !sameText && url === english.src ? "A taller translated line" : "Line"),
	);
	vi.stubGlobal("fetch", fetch);
	render(
		<>
			<VideoPlayer controller={player} src="/lesson.mp4" captions={[spanish, english]} defaultCaption="es">
				<VideoPlayerVideo />
			</VideoPlayer>
			<Transcript player={player} />
		</>,
	);
	await act(settle);
	await player.cuesFor("en");
	const panel = screen.getByRole("listbox");
	const line = screen.getAllByRole("option")[4]!;
	act(() => line.focus());
	vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 260, 160));
	vi.spyOn(line, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 320, 260, 80));
	const scrollTo = vi.fn();
	Object.defineProperty(panel, "scrollTo", { value: scrollTo });
	act(() => player.setCaption("en"));
	await act(settle);
	expect(document.activeElement).toBe(line);
	if (!sameText) expect(scrollTo).toHaveBeenCalledWith({ top: 280, behavior: "auto" });
	expect(fetch).toHaveBeenCalledTimes(2);
});

it.each([
	"shared URL",
	"batched switch",
])("keeps keyboard navigation when the final cues are already rendered (%s)", async (scenario) => {
	const player = createVideoPlayerController();
	const shared = scenario === "shared URL";
	const fetch = vi.fn(async (url: string) => track(5, url === english.src ? "Translated" : "Line"));
	vi.stubGlobal("fetch", fetch);
	render(
		<>
			<VideoPlayer
				controller={player}
				src="/lesson.mp4"
				captions={[spanish, shared ? { ...english, src: spanish.src } : english]}
				defaultCaption="es"
			>
				<VideoPlayerVideo />
			</VideoPlayer>
			<Transcript player={player} />
		</>,
	);
	await act(settle);
	await player.cuesFor("en");
	const fourth = screen.getAllByRole("option")[3]!;
	act(() => fourth.focus());
	act(() => {
		player.setCaption("en");
		if (!shared) player.setCaption("es");
	});
	await act(settle);
	const options = screen.getAllByRole("option");
	expect(player.getState()?.caption).toBe(shared ? "en" : "es");
	expect(fetch).toHaveBeenCalledTimes(shared ? 1 : 2);
	expect(document.activeElement).toBe(fourth);
	expect(options.map((line) => line.tabIndex)).toEqual([-1, -1, -1, 0, -1]);
	fireEvent.keyDown(fourth, { key: "ArrowUp" });
	await act(settle);
	expect(document.activeElement).toBe(options[2]);
});

it("waits for locale-based keys to commit even when both tracks share their cue array", async () => {
	const player = createVideoPlayerController();
	const fetch = vi.fn(async () => track(5));
	vi.stubGlobal("fetch", fetch);
	render(
		<>
			<VideoPlayer
				controller={player}
				src="/lesson.mp4"
				captions={[spanish, { ...english, src: spanish.src }]}
				defaultCaption="es"
			>
				<VideoPlayerVideo />
			</VideoPlayer>
			<Transcript player={player}>
				{({ locale, cues }) =>
					cues.map((cue, index) => <TranscriptCue key={`${locale}:${cue.start}`} data-locale={locale} value={index} />)
				}
			</Transcript>
		</>,
	);
	await act(settle);
	const panel = screen.getByRole("listbox");
	const bounds = HTMLElement.prototype.getBoundingClientRect;
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
		if (this === panel) return new DOMRect(0, 0, 260, 160);
		if (this.getAttribute("role") !== "option") return bounds.call(this);
		const height = this.dataset.locale === "en" ? 80 : 32;
		return new DOMRect(0, [...panel.children].indexOf(this) * height - panel.scrollTop, 260, height);
	});
	Object.defineProperty(panel, "scrollTo", {
		value: ({ top }: { top: number }) => {
			panel.scrollTop = top;
		},
	});
	act(() => screen.getAllByRole("option")[0]!.focus());
	for (let step = 0; step < 3; step++) fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
	const previous = screen.getAllByRole("option")[3]!;
	expect(document.activeElement).toBe(previous);
	await act(async () => {
		await Promise.resolve();
		player.setCaption("en");
		await Promise.resolve();
	});
	await act(settle);
	const lines = screen.getAllByRole("option");
	expect(fetch).toHaveBeenCalledTimes(1);
	expect(lines[3]).not.toBe(previous);
	expect(lines[3]?.dataset.locale).toBe("en");
	expect(document.activeElement).toBe(lines[3]);
	expect(lines.map((line) => line.tabIndex)).toEqual([-1, -1, -1, 0, -1]);
	expect(lines[3]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(160);
	fireEvent.keyDown(lines[3]!, { key: "ArrowUp" });
	await act(settle);
	expect(document.activeElement).toBe(lines[2]);
});

it.each([0, 100, 1000])("restores the fourth option after a cached file shifts custom keys by %i ms", async (shift) => {
	const player = createVideoPlayerController();
	const fetch = vi.fn(async (url: string) => {
		if (url === spanish.src) return track(5);
		const stamp = (index: number) =>
			`00:00:0${index + Math.floor(shift / 1000)}.${String(shift % 1000).padStart(3, "0")}`;
		const lines = Array.from(
			{ length: 5 },
			(_, index) => `${stamp(index)} --> ${stamp(index + 1)}\nTranslated ${index + 1}`,
		);
		return new Response(`WEBVTT\n\n${lines.join("\n\n")}`);
	});
	vi.stubGlobal("fetch", fetch);
	render(
		<>
			<VideoPlayer controller={player} src="/lesson.mp4" captions={[spanish, english]} defaultCaption="es">
				<VideoPlayerVideo />
			</VideoPlayer>
			<Transcript player={player}>
				{({ cues }) => cues.map((cue, index) => <TranscriptCue key={cue.start} value={index} />)}
			</Transcript>
		</>,
	);
	await act(settle);
	await player.cuesFor("en");
	const panel = screen.getByRole("listbox");
	act(() => screen.getAllByRole("option")[3]!.focus());
	const bounds = HTMLElement.prototype.getBoundingClientRect;
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
		if (this === panel) return new DOMRect(0, 0, 260, 160);
		if (this.getAttribute("role") !== "option") return bounds.call(this);
		const height = this.textContent?.includes("Translated") ? 80 : 32;
		return new DOMRect(0, [...panel.children].indexOf(this) * height - panel.scrollTop, 260, height);
	});
	Object.defineProperty(panel, "scrollTo", {
		value: ({ top }: { top: number }) => {
			panel.scrollTop = top;
		},
	});
	await act(async () => {
		await Promise.resolve();
		player.setCaption("en");
		await Promise.resolve();
	});
	await act(settle);
	const lines = screen.getAllByRole("option");
	expect(lines[3]?.textContent).toContain("Translated 4");
	expect(document.activeElement).toBe(lines[3]);
	expect(lines.map((line) => line.tabIndex)).toEqual([-1, -1, -1, 0, -1]);
	expect(lines[3]!.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
	expect(lines[3]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(160);
	expect(fetch).toHaveBeenCalledTimes(2);
});
