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
