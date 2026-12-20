// @vitest-environment jsdom

import { createPortal } from "react-dom";
import { act, fireEvent, render } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { expect, it, vi } from "vitest";
import { pointer, renderSeekBar, SRC, time } from "./seek-test-setup";
import { VideoPlayer, VideoPlayerSeek, VideoPlayerTime, VideoPlayerVideo } from "./video-player";

it.each(["local", "iframe"])("releases a key in the %s document that owns the seek control", async (target) => {
	const frame = document.body.appendChild(document.createElement("iframe"));
	const doc = target === "iframe" ? frame.contentDocument! : document;
	const portal = doc.body.appendChild(doc.createElement("div"));
	const view = render(
		<VideoPlayer src={SRC}>
			<VideoPlayerVideo />
			{createPortal(<VideoPlayerSeek />, portal)}
			<VideoPlayerTime />
		</VideoPlayer>,
	);
	try {
		const video = view.container.querySelector("video")!;
		Object.defineProperty(video, "duration", { value: 120 });
		video.currentTime = 10;
		fireEvent.loadedMetadata(video);
		fireEvent.timeUpdate(video);
		await act(settle);
		const input = portal.querySelector<HTMLInputElement>('input[type="range"]')!;
		input.focus();
		fireEvent.keyDown(input, { key: "PageUp" });
		await act(settle);
		expect(time()).toBe("0:20 / 2:00");
		fireEvent.keyUp(input, { key: "PageUp" });
		await act(settle);
		expect(video.currentTime).toBe(20);
		video.currentTime = 35;
		fireEvent.timeUpdate(video);
		await act(settle);
		expect(time()).toBe("0:35 / 2:00");
	} finally {
		view.unmount();
		portal.remove();
		frame.remove();
	}
});

it.each(["key", "pointer"])("cancels a %s seek moved into a disabled fieldset", async (method) => {
	const { video, control, seek, playTo } = await renderSeekBar();
	const root = control.closest("[data-slot=video-player]")!;
	const field = document.createElement("fieldset");
	if (method === "key") fireEvent.keyDown(seek, { key: "PageUp" });
	else fireEvent.pointerDown(control, pointer(50));
	await act(settle);
	field.disabled = true;
	root.before(field);
	field.append(root);
	try {
		await act(settle);
		expect(seek.matches(":disabled")).toBe(true);
		await playTo(35);
		const displayed = time();
		field.disabled = false;
		await act(settle);
		fireEvent.pointerUp(control, { ...pointer(50), buttons: 0 });
		fireEvent.keyUp(seek, { key: "PageUp" });
		await act(settle);
		expect([displayed, video.currentTime]).toEqual(["0:35 / 2:00", 35]);
	} finally {
		field.replaceWith(root);
	}
});

it.each(["key", "pointer"])("drops an active %s seek when duration becomes unknown before render", async (method) => {
	const { video, control, seek, playTo } = await renderSeekBar();
	if (method === "pointer") fireEvent.pointerDown(control, pointer(50));
	else fireEvent.keyDown(seek, { key: "PageUp" });
	await act(settle);
	await playTo(35);
	const writes = vi.spyOn(video, "currentTime", "set");
	await act(async () => {
		Object.defineProperty(video, "duration", { value: Infinity });
		video.dispatchEvent(new Event("durationchange"));
		if (method === "pointer") fireEvent.pointerUp(control, { ...pointer(50), buttons: 0 });
		else fireEvent.keyUp(seek, { key: "PageUp" });
		await settle();
	});
	expect(writes).not.toHaveBeenCalled();
	expect([video.currentTime, time()]).toEqual([35, "0:35 / 0:00"]);
});
