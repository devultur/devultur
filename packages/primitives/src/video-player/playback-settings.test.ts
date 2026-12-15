// @vitest-environment jsdom
// The React parts tests cover controlled updates across renders.
import { createAgent } from "@ui-sdk/core/agent";
import { mount } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubMediaPlayback } from "./jsdom-media";
import { SETTLE_MS } from "./playback-settings";
import type { VideoPlayerChangeDetails, VideoPlayerOptions } from "./state";
import { videoPlayer } from "./video-player";

const SRC = "https://cdn.example.com/clip.mp4";
const MARKUP = `<root><video as="video"></video><play as="button">Play</play><mute as="button">Mute</mute><fullscreen as="button">Full</fullscreen></root>`;

type Change = [string, unknown, string];

function mountPlayer(options: VideoPlayerOptions = {}) {
	const changes: Change[] = [];
	const record = (key: string) => (value: unknown, details: VideoPlayerChangeDetails) =>
		changes.push([key, value, details.reason]);
	const view = mount(
		videoPlayer,
		{
			src: SRC,
			onVolumeChange: record("volume"),
			onMutedChange: record("muted"),
			onPlaybackRateChange: record("playbackRate"),
			...options,
		},
		MARKUP,
	);
	return { view, changes, video: view.part("video") as HTMLVideoElement };
}

beforeEach(stubMediaPlayback);

afterEach(() => {
	vi.useRealTimers();
	document.body.innerHTML = "";
});

describe("playback settings", () => {
	it("lets the app reaffirm its current volume or mute during an agent request", async () => {
		const agent = createAgent();
		const { view, video } = mountPlayer({
			defaultVolume: 0.2,
			onVolumeChange: (level) => {
				if (level > 0.2) view.api.setVolume(0.2);
			},
			onMutedChange: (muted) => {
				if (!muted) view.api.setMuted(true);
			},
		});
		try {
			const result = await agent.act({ steps: [{ ref: "Video player", action: "setVolume", args: [1] }] });
			expect(result.ok).toBe(false);
			expect(video.volume).toBe(0.2);
			view.api.setMuted(true);
			view.api.setMuted(false);
			expect(video.muted).toBe(true);
		} finally {
			view.unmount();
		}
	});

	it("keeps the player muted when the down arrow lowers the volume", async () => {
		const { view, video, changes } = mountPlayer();
		try {
			view.root.focus();
			await view.keys("m");
			await view.keys("ArrowDown");
			expect([video.muted, video.volume]).toEqual([true, 0.9]);
			expect(changes).toEqual([
				["muted", true, "shortcut"],
				["volume", 0.9, "shortcut"],
			]);
			await view.keys("ArrowUp");
			expect([video.muted, video.volume]).toEqual([false, 1]);
		} finally {
			view.unmount();
		}
	});

	it.each(["api", "mute then volume", "media"])("keeps a reaffirmed limit silent (%s)", (input) => {
		const { view, video } = mountPlayer({
			defaultMuted: true,
			defaultVolume: 0.2,
			onVolumeChange: () => {
				if (input === "mute then volume") view.api.setMuted(true);
				view.api.setVolume(0.2);
			},
		});
		try {
			if (input === "media") {
				video.volume = 1;
				video.dispatchEvent(new Event("volumechange"));
			} else view.api.setVolume(1);
			expect([video.muted, video.volume]).toEqual([true, 0.2]);
		} finally {
			view.unmount();
		}
	});

	it.each([
		["canceled", { onVolumeChange: (_level: number, details: VideoPlayerChangeDetails) => details.cancel() }],
		["controlled", { volume: 1 }],
	] as const)("keeps a %s volume request from unmuting at the previous level", async (_kind, options) => {
		const agent = createAgent();
		const { view, video, changes } = mountPlayer({ defaultMuted: true, ...options });
		try {
			const result = await agent.act({ steps: [{ ref: "Video player", action: "setVolume", args: [0.5] }] });
			expect(result.ok).toBe(false);
			expect(view.state).toMatchObject({ muted: true, volume: 1 });
			expect([video.muted, video.volume]).toEqual([true, 1]);
			expect(changes).not.toContainEqual(["muted", false, "imperative"]);
			view.api.setVolume(1);
			expect(video.muted).toBe(false);
		} finally {
			view.unmount();
		}
	});

	it("leaves the volume at zero if the app cancels unmuting", () => {
		const { view, video } = mountPlayer({
			defaultMuted: true,
			defaultVolume: 0,
			onMutedChange: (_muted, details) => details.cancel(),
		});
		try {
			view.api.setMuted(false);
			expect([video.muted, video.volume]).toEqual([true, 0]);
		} finally {
			view.unmount();
		}
	});

	it("crosses zero even when the difference is smaller than the rounding tolerance", () => {
		const { view, video } = mountPlayer();
		try {
			view.api.setVolume(0.0005);
			expect(video.volume).toBe(0.0005);
			view.api.setVolume(0);
			expect(video.volume).toBe(0);
			expect(view.root.hasAttribute("data-muted")).toBe(true);
			view.api.toggleMuted();
			expect(video.volume).toBe(0.0005);
			expect(view.root.hasAttribute("data-muted")).toBe(false);
		} finally {
			view.unmount();
		}
	});

	it("starts the video at `defaultVolume`, `defaultMuted` and `defaultPlaybackRate`", () => {
		const { view, video } = mountPlayer({ defaultVolume: 0.4, defaultMuted: true, defaultPlaybackRate: 1.5 });
		try {
			expect([video.volume, video.muted, video.playbackRate, video.defaultPlaybackRate]).toEqual([0.4, true, 1.5, 1.5]);
			expect([view.state.volume, view.state.muted, view.state.playbackRate]).toEqual([0.4, true, 1.5]);
			expect(view.part("mute")?.getAttribute("aria-label")).toBe("Unmute");
		} finally {
			view.unmount();
		}
	});

	it("tells `on<Key>Change` why each setting changed, and the video follows", async () => {
		const { view, changes, video } = mountPlayer({ defaultVolume: 0.7 });
		try {
			await view.click(view.part("mute") as HTMLElement);
			view.root.focus();
			await view.keys("m");
			await view.keys("ArrowUp");
			view.api.setPlaybackRate(2);

			expect(changes).toEqual([
				["muted", true, "press"],
				["muted", false, "shortcut"],
				["volume", 0.8, "shortcut"],
				["playbackRate", 2, "imperative"],
			]);
			expect([video.muted, video.volume, video.playbackRate, video.defaultPlaybackRate]).toEqual([false, 0.8, 2, 2]);
		} finally {
			view.unmount();
		}
	});

	it("brings the last audible volume back when the mute button is pressed at volume 0", async () => {
		const { view, changes, video } = mountPlayer({ defaultVolume: 0.6 });
		try {
			view.api.setVolume(0);
			await view.click(view.part("mute") as HTMLElement);

			expect(changes).toEqual([
				["volume", 0, "imperative"],
				["volume", 0.6, "press"],
			]);
			expect(video.volume).toBe(0.6);
		} finally {
			view.unmount();
		}
	});

	it("takes a change the video made on its own, like from the browser's controls, and tells it as `media`", async () => {
		const { view, changes, video } = mountPlayer();
		try {
			video.volume = 0.3;
			video.playbackRate = 1.25;
			// Another change of the state before the media events, which come as tasks as in a browser, leaves them be.
			view.api.seek(5);
			await new Promise((resolve) => setTimeout(resolve, 0));

			expect(changes).toEqual([
				["volume", 0.3, "media"],
				["playbackRate", 1.25, "media"],
			]);
			expect([view.state.volume, view.state.playbackRate]).toEqual([0.3, 1.25]);
		} finally {
			view.unmount();
		}
	});

	it("keeps a canceled change out of the video, and puts back at once one the video made", async () => {
		const { view, video } = mountPlayer({
			onVolumeChange: (_volume: number, details: VideoPlayerChangeDetails) => details.cancel(),
		});
		try {
			view.api.setVolume(0.5);
			expect([view.state.volume, video.volume]).toEqual([1, 1]);

			video.volume = 0.2;
			await new Promise((resolve) => setTimeout(resolve, 0));
			expect([view.state.volume, video.volume]).toEqual([1, 1]);
		} finally {
			view.unmount();
		}
	});

	it("puts back at once a canceled change of a setting the app doesn't control, while another is controlled", async () => {
		const { view, video } = mountPlayer({
			volume: 1,
			onPlaybackRateChange: (_rate: number, details: VideoPlayerChangeDetails) => details.cancel(),
		});
		try {
			video.playbackRate = 2;
			await new Promise((resolve) => setTimeout(resolve, 0));
			expect([view.state.playbackRate, video.playbackRate]).toEqual([1, 1]);
		} finally {
			view.unmount();
		}
	});

	it("puts back a change the video made that a controlled option didn't take, a while later", () => {
		const onVolumeChange = vi.fn();
		const { view, video } = mountPlayer({ volume: 1, onVolumeChange });
		try {
			vi.useFakeTimers();
			video.volume = 0.2;
			vi.advanceTimersByTime(0);
			expect(onVolumeChange).toHaveBeenCalledWith(0.2, expect.objectContaining({ reason: "media" }));
			expect(view.state.volume).toBe(1);
			vi.advanceTimersByTime(SETTLE_MS - 1);
			expect(video.volume).toBe(0.2);
			vi.advanceTimersByTime(1);
			expect(video.volume).toBe(1);
		} finally {
			view.unmount();
		}
	});

	it("leaves the volume to a device that keeps it, like an iPhone, without telling it as a change", async () => {
		const volume = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "volume");
		Object.defineProperty(HTMLMediaElement.prototype, "volume", { configurable: true, get: () => 1, set: () => {} });
		try {
			const { view, changes, video } = mountPlayer({ defaultVolume: 0.3 });
			try {
				expect(view.state.volume).toBe(1);
				await view.click(view.part("mute") as HTMLElement);
				await new Promise((resolve) => setTimeout(resolve, 0));
				expect(video.muted).toBe(true);
				expect(changes).toEqual([["muted", true, "press"]]);
			} finally {
				view.unmount();
			}
		} finally {
			if (volume) Object.defineProperty(HTMLMediaElement.prototype, "volume", volume);
		}
	});

	it("leaves the buttons their native role, and names the player's key for each", () => {
		const { view } = mountPlayer();
		try {
			const keys = ["play", "mute", "fullscreen"].map((slot) => {
				const button = view.part(slot as "play") as HTMLElement;
				expect(button.hasAttribute("role"), slot).toBe(false);
				return button.getAttribute("aria-keyshortcuts");
			});
			expect(keys).toEqual(["K", "M", "F"]);
		} finally {
			view.unmount();
		}
	});
});

it("restores a canceled controlled mute immediately", () => {
	const { view, video } = mountPlayer({ muted: true, onMutedChange: (_, details) => details.cancel() });
	try {
		video.muted = false;
		video.dispatchEvent(new Event("volumechange"));
		expect([video.muted, view.state.muted]).toEqual([true, true]);
	} finally {
		view.unmount();
	}
});
it("leaves a muted player muted after a canceled volume request", () => {
	const { view, video } = mountPlayer({
		defaultMuted: true,
		defaultVolume: 0.5,
		onVolumeChange: (_, details) => details.cancel(),
	});
	try {
		view.api.setVolume(0.75);
		expect([video.volume, video.muted]).toEqual([0.5, true]);
	} finally {
		view.unmount();
	}
});

it("keeps controlled sound muted until a volume request is accepted", () => {
	const { view, video } = mountPlayer({ defaultMuted: true, volume: 1 });
	try {
		view.api.setVolume(0.1);
		expect([video.volume, video.muted]).toEqual([1, true]);
	} finally {
		view.unmount();
	}
});
it("keeps sound muted when lowering the level by keyboard", () => {
	const { view, video } = mountPlayer({ defaultMuted: true, defaultVolume: 1 });
	try {
		view.api.setVolume(0.9, { reason: "shortcut" });
		expect([video.volume, video.muted]).toEqual([0.9, true]);
	} finally {
		view.unmount();
	}
});
