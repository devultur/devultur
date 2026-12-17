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
