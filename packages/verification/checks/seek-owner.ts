import { settle } from "../server";
import type { Context } from "./context";

// Let the slider render the first contact before a second contact grabs the visible thumb.
export async function seekOwner({ page, open, verify }: Context) {
	await open("split", 352);
	const seek = page.locator('[data-slot="video-player-seek"] [data-slot="slider-control"]').first();
	await seek.evaluate((control) => {
		const rect = control.getBoundingClientRect();
		control.dispatchEvent(
			new PointerEvent("pointerdown", {
				pointerId: 21,
				pointerType: "touch",
				isPrimary: true,
				bubbles: true,
				cancelable: true,
				buttons: 1,
				clientX: rect.left + rect.width / 4,
			}),
		);
	});
	await settle(page);
	const handoff = await seek.evaluate((control) => {
		const thumb = control.querySelector('[data-slot="slider-thumb"]')!;
		const rect = control.getBoundingClientRect();
		const video = document.querySelector("video")!;
		const state = window.player.getState()!;
		const active =
			control.hasAttribute("data-dragging") &&
			!!control.closest('[data-slot="slider"][data-dragging]') &&
			["track", "indicator", "thumb"].every((part) =>
				control.querySelector(`[data-slot="slider-${part}"]`)?.hasAttribute("data-dragging"),
			);
		const writes: number[] = [];
		const time = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime")!;
		Object.defineProperty(video, "currentTime", {
			configurable: true,
			get() {
				return time.get!.call(video);
			},
			set(seconds: number) {
				writes.push(seconds);
				time.set!.call(video, seconds);
			},
		});
		let parentClicks = 0;
		const parent = control.parentElement!;
		const listener = {
			handleEvent() {
				parentClicks++;
			},
		};
		parent.addEventListener("click", listener);
		try {
			for (const type of ["pointerdown", "pointermove", "pointerup"]) {
				thumb.dispatchEvent(
					new PointerEvent(type, {
						pointerId: 22,
						pointerType: "touch",
						isPrimary: true,
						button: type === "pointermove" ? -1 : 0,
						buttons: type === "pointerup" ? 0 : 1,
						bubbles: true,
						cancelable: true,
						clientX: rect.left + rect.width * (type === "pointerdown" ? 0.31 : 0.81),
					}),
				);
			}
			const clicked = control.dispatchEvent(new MouseEvent("click", { detail: 1, bubbles: true, cancelable: true }));
			return {
				active,
				parentClicks,
				clicked,
				writes,
				duration: state.duration,
				preview: state.scrub,
				video: video.currentTime,
				controller: window.player.getState()!.currentTime,
			};
		} finally {
			parent.removeEventListener("click", listener);
			Reflect.deleteProperty(video, "currentTime");
		}
	});
	const target = Math.round(handoff.duration * 0.25) + handoff.duration / 2;
	verify("active thumb", handoff, handoff.active && handoff.preview === Math.round(handoff.duration / 4));
	verify(
		"thumb origin",
		handoff,
		handoff.writes.length === 1 &&
			handoff.writes[0] === Math.round(target) &&
			handoff.video === Math.round(target) &&
			handoff.controller === Math.round(target),
	);
	verify("drag click", handoff, !handoff.clicked && handoff.parentClicks === 0);
	await settle(page);
	const outside = await seek.evaluate((control) => {
		const rect = control.getBoundingClientRect();
		for (const [target, pointerId] of [
			[control, 23],
			[document.body, 24],
		] as const) {
			target.dispatchEvent(
				new PointerEvent("pointerdown", {
					pointerId,
					pointerType: "touch",
					isPrimary: true,
					buttons: 1,
					bubbles: true,
					cancelable: true,
					clientX: rect.left + rect.width / 4,
				}),
			);
		}
		const escaped = document.body.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
		);
		return { escaped, preview: window.player.getState()!.scrub, time: document.querySelector("video")!.currentTime };
	});
	verify("outside contact", outside, outside.escaped && outside.preview === null && outside.time === handoff.video);
	const beforeDisable = await seek.evaluate((control) => {
		const input = control.querySelector('input[type="range"]')!;
		input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
		return window.player.getState()!.scrub;
	});
	await settle(page);
	await seek.evaluate((control) => {
		const fieldset = document.createElement("fieldset");
		fieldset.style.cssText = "flex: 1; min-width: 0; padding: 0; border: 0; width: 100%";
		const root = control.closest('[data-slot="video-player-seek"]')!;
		root.before(fieldset);
		fieldset.append(root);
		fieldset.disabled = true;
	});
	await settle(page);
	const afterDisable = await seek.evaluate((control) => {
		const fieldset = control.closest("fieldset")!;
		const input = control.querySelector('input[type="range"]')!;
		const preview = window.player.getState()!.scrub;
		fieldset.disabled = false;
		input.dispatchEvent(new KeyboardEvent("keyup", { key: "ArrowLeft", bubbles: true, cancelable: true }));
		fieldset.disabled = true;
		return {
			preview,
			video: document.querySelector("video")!.currentTime,
			controller: window.player.getState()!.currentTime,
		};
	});
	verify(
		"new fieldset",
		{ beforeDisable, afterDisable },
		beforeDisable === handoff.controller - 1 &&
			afterDisable.preview === null &&
			afterDisable.video === handoff.video &&
			afterDisable.controller === handoff.controller,
	);
	await settle(page);
	const disabled = await seek.evaluate((control) => {
		const rect = control.getBoundingClientRect();
		const input = control.querySelector('input[type="range"]')!;
		const video = document.querySelector("video")!;
		const time = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime")!;
		const writes: number[] = [];
		Object.defineProperty(video, "currentTime", {
			configurable: true,
			get() {
				return time.get!.call(video);
			},
			set(seconds: number) {
				writes.push(seconds);
				time.set!.call(video, seconds);
			},
		});
		try {
			control.dispatchEvent(
				new PointerEvent("pointerdown", {
					bubbles: true,
					cancelable: true,
					pointerId: 25,
					pointerType: "mouse",
					buttons: 1,
					clientX: rect.left + rect.width / 4,
				}),
			);
			return {
				writes,
				video: video.currentTime,
				controller: window.player.getState()!.currentTime,
				trackWidth: control.querySelector('[data-slot="slider-track"]')!.getBoundingClientRect().width,
				disabled: input.matches(":disabled"),
				preview: window.player.getState()!.scrub,
				dragging: control.hasAttribute("data-dragging"),
			};
		} finally {
			Reflect.deleteProperty(video, "currentTime");
		}
	});
	verify(
		"disabled control",
		disabled,
		disabled.disabled &&
			disabled.trackWidth > 0 &&
			disabled.preview === null &&
			!disabled.dragging &&
			disabled.writes.length === 0 &&
			disabled.controller === handoff.controller &&
			disabled.video === handoff.video,
	);
}

export async function seekLifecycle({ page, open, verify }: Context) {
	await open("seekPortal", 480);
	const input = page.frameLocator("iframe").locator('input[type="range"]');
	await input.press("PageUp");
	await settle(page);
	const released = await page.evaluate(() => ({
		time: document.querySelector("video")!.currentTime,
		controller: window.player.getState()!.currentTime,
		preview: window.player.getState()!.scrub,
	}));
	verify("portal release", released, released.time === 10 && released.controller === 10 && released.preview === null);

	await open("split", 480);
	const lost = await page.evaluate(() => {
		const video = document.querySelector("video")!;
		const input = document.querySelector('[data-slot="video-player-seek"] input[type="range"]')!;
		input.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp", bubbles: true, cancelable: true }));
		const before = window.player.getState()!.scrub;
		Object.defineProperty(video, "duration", { configurable: true, value: Infinity });
		video.dispatchEvent(new Event("durationchange"));
		const preview = window.player.getState()!.scrub;
		input.dispatchEvent(new KeyboardEvent("keyup", { key: "PageUp", bubbles: true, cancelable: true }));
		return {
			before,
			preview,
			time: video.currentTime,
			controller: window.player.getState()!.currentTime,
			duration: window.player.getState()!.duration,
		};
	});
	verify(
		"duration lost",
		lost,
		lost.before === 10 && lost.preview === null && lost.time === 0 && lost.controller === 0 && lost.duration === 0,
	);
}
