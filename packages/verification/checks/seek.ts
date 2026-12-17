import type { Fixture } from "../fixtures";
import { settle } from "../server";
import { box, type Context, near } from "./context";

export async function seekAtThreeQuarters({ page, engine, verify }: Context, fixture: Fixture, width: number) {
	const seek = await box(page, "seek");
	const x = seek.x + 0.75 * seek.width,
		y = seek.y + seek.height / 2;
	if (engine === "chromium") await page.touchscreen.tap(x, y);
	else await page.mouse.click(x, y);
	await settle(page);
	const times = await page.evaluate(() => {
		const video = document.querySelector("video")!;
		return { duration: video.duration, video: video.currentTime, controller: window.player.getState()!.currentTime };
	});
	const expected = times.duration * 0.75;
	// The slider has a one-second step. Each signal must be within half a step.
	verify(
		"seek",
		{ fixture, width, expected, ...times },
		times.duration > 0 && near(times.video, expected, 0.5) && near(times.controller, expected, 0.5),
	);
}

// A thumb press has no initial value change. End in the same task as the
// first move, before the slider's scheduled sample can run.
export async function stoppedSeek({ page, open, verify }: Context) {
	await open("split", 352);
	await page.evaluate(() => {
		const root = document.querySelector('[data-slot="video-player"]')!;
		const seek = root.querySelector('[data-slot="video-player-seek"]')!;
		const thumb = seek.querySelector('[data-slot="slider-thumb"]')!;
		const track = seek.querySelector('[data-slot="slider-control"]')!.getBoundingClientRect();
		const start = thumb.getBoundingClientRect();
		root.addEventListener("pointerup", (event) => event.stopPropagation(), { once: true });
		for (const type of ["pointerdown", "pointermove", "pointerup"]) {
			const clientX = type === "pointerdown" ? start.left + start.width / 2 : track.left + track.width * 0.75;
			thumb.dispatchEvent(
				new PointerEvent(type, {
					pointerId: 42,
					pointerType: "mouse",
					isPrimary: true,
					button: 0,
					buttons: type === "pointerup" ? 0 : 1,
					bubbles: true,
					clientX,
					clientY: track.top + track.height / 2,
				}),
			);
		}
	});
	await settle(page);
	await settle(page);
	const times = await page.evaluate(() => {
		const video = document.querySelector("video")!;
		return { duration: video.duration, actual: video.currentTime, controller: window.player.getState()!.currentTime };
	});
	const expected = times.duration * 0.75;
	verify(
		"stopped seek",
		times,
		times.duration > 0 && near(times.actual, expected, 0.5) && near(times.controller, expected, 0.5),
	);

	const lingering = await page
		.locator('[data-slot="video-player-seek"] [data-slot="slider-thumb"]')
		.first()
		.evaluate((el) => el.hasAttribute("data-dragging"));
	await page.evaluate(() => {
		const control = document.querySelector('[data-slot="video-player-seek"] [data-slot="slider-control"]')!;
		const track = control.getBoundingClientRect();
		for (const type of ["pointerdown", "pointerup"]) {
			control.dispatchEvent(
				new PointerEvent(type, {
					pointerId: 44,
					pointerType: "pen",
					isPrimary: true,
					button: 0,
					buttons: type === "pointerup" ? 0 : 1,
					bubbles: true,
					clientX: track.left + track.width / 2,
					clientY: track.top + track.height / 2,
				}),
			);
		}
	});
	await settle(page);
	const next = await page.evaluate(() => ({
		video: document.querySelector("video")!.currentTime,
		controller: window.player.getState()!.currentTime,
	}));
	verify(
		"next pointer",
		{ lingering, next },
		!lingering && near(next.video, times.duration / 2, 0.5) && near(next.controller, times.duration / 2, 0.5),
	);
}

// No frame or timer between the release and the next input.
export async function immediateSeek({ page, open, verify }: Context) {
	await open("split", 352);
	for (const follow of ["ArrowRight", "hover", "Escape", "touch", "handoff"] as const) {
		const released = await page.evaluate((action) => {
			const parent = document.querySelector('[data-slot="video-player"]')!;
			const control = parent.querySelector('[data-slot="video-player-seek"] [data-slot="slider-control"]')!;
			const input = control.querySelector('input[type="range"]')!;
			const rect = control.getBoundingClientRect();
			parent.addEventListener("pointerup", (ev) => ev.stopPropagation(), { once: true });
			if (action === "handoff") {
				control.dispatchEvent(
					new PointerEvent("pointerdown", {
						bubbles: true,
						cancelable: true,
						button: 0,
						buttons: 1,
						pointerId: 11,
						pointerType: "touch",
						isPrimary: true,
						clientX: rect.left + rect.width / 4,
					}),
				);
			}
			for (const type of ["pointerdown", "pointermove", "pointerup"]) {
				control.dispatchEvent(
					new PointerEvent(type, {
						pointerId: 12,
						pointerType: action === "handoff" ? "touch" : "pen",
						isPrimary: true,
						bubbles: true,
						cancelable: true,
						button: type === "pointermove" ? -1 : 0,
						buttons: type === "pointerup" ? 0 : 1,
						clientX: rect.left + rect.width * (type === "pointerdown" ? 0.25 : 0.75),
						clientY: rect.top + rect.height / 2,
					}),
				);
			}
			const { duration, currentTime } = window.player.getState()!;
			if (action === "hover")
				document.body.dispatchEvent(
					new PointerEvent("pointermove", {
						pointerId: 12,
						pointerType: "pen",
						isPrimary: true,
						bubbles: true,
						buttons: 0,
						button: -1,
						clientX: rect.right,
					}),
				);
			if (action === "Escape" || action === "ArrowRight") {
				for (const type of ["keydown", "keyup"])
					input.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true, key: action }));
			}
			if (action === "touch" || action === "handoff") {
				for (const type of ["pointerdown", "pointerup"])
					control.dispatchEvent(
						new PointerEvent(type, {
							pointerId: 13,
							pointerType: action === "touch" ? "touch" : "mouse",
							isPrimary: true,
							bubbles: true,
							cancelable: true,
							button: 0,
							buttons: type === "pointerup" ? 0 : 1,
							clientX: rect.left + rect.width / 2,
							clientY: rect.top + rect.height / 2,
						}),
					);
			}
			return { duration, currentTime };
		}, follow);
		const at = Math.round(released.duration * 0.75);
		verify(
			follow === "handoff" ? "handoff release" : "release time",
			{ follow, released },
			at > 0 && near(released.currentTime, at, 0.5),
		);
		await settle(page);
		const after = await page.evaluate(() => ({
			video: document.querySelector("video")!.currentTime,
			controller: window.player.getState()!.currentTime,
			dragging: !!document.querySelector('[data-slot="video-player-seek"] [data-dragging]'),
		}));
		const expected =
			follow === "touch" || follow === "handoff"
				? Math.round(released.duration / 2)
				: at + (follow === "ArrowRight" ? 1 : 0);
		verify(
			`immediate ${follow}`,
			{ expected, after },
			!after.dragging && near(after.video, expected, 0.5) && near(after.controller, expected, 0.5),
		);
	}
}
