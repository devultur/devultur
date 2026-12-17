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
		const active = control.hasAttribute("data-dragging") && control.querySelectorAll("[data-dragging]").length === 3;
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
						clientX: rect.left + rect.width * (type === "pointerdown" ? 0.25 : 0.75),
					}),
				);
			}
			const clicked = control.dispatchEvent(new MouseEvent("click", { detail: 1, bubbles: true, cancelable: true }));
			return {
				active,
				clicked,
				writes,
				duration: state.duration,
				preview: state.scrub,
				video: video.currentTime,
				controller: window.player.getState()!.currentTime,
			};
		} finally {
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
	verify("drag click", handoff, !handoff.clicked);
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
	await seek.evaluate((control) => {
		const fieldset = document.createElement("fieldset");
		const root = control.closest('[data-slot="slider"]')!;
		root.before(fieldset);
		fieldset.append(root);
		fieldset.disabled = true;
	});
	await settle(page);
	const disabled = await seek.evaluate((control) => {
		const rect = control.getBoundingClientRect();
		const input = control.querySelector('input[type="range"]')!;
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
			disabled: input.matches(":disabled"),
			preview: window.player.getState()!.scrub,
			dragging: control.hasAttribute("data-dragging"),
		};
	});
	verify("disabled control", disabled, disabled.disabled && disabled.preview === null && !disabled.dragging);
}
