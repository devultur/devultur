import { settle } from "../server";
import type { Context } from "./context";
import { numberedTrack, transcriptControls } from "./track-replacement";

export async function localeFocus({ page, open, verify }: Context) {
	const { list, position } = transcriptControls(page);
	let downloads = 0;
	await page.route("**/transcript.vtt", (route) => {
		downloads++;
		return route.fulfill({ contentType: "text/vtt", body: numberedTrack(5) });
	});
	await open("localeTracks");
	await list.getByRole("option").first().focus();
	for (let step = 0; step < 3; step++) await page.keyboard.press("ArrowDown");
	await settle(page);
	const before = await position();
	const reused = await page.evaluate(async () => {
		const original = window.player.getState()?.cues;
		await Promise.resolve();
		window.player.setCaption("en");
		return window.player.getState()?.cues === original;
	});
	await list.locator('[data-locale="en"]').nth(3).waitFor();
	await settle(page);
	const after = await position();
	verify(
		"locale key focus",
		{ before, after, downloads, reused },
		downloads === 1 &&
			reused &&
			before.focus === "0:03 New 4" &&
			before.stops.join() === "4" &&
			after.focus === before.focus &&
			after.stops.join() === "4" &&
			after.page === before.page &&
			after.top !== null &&
			after.top >= 0 &&
			after.bottom !== null &&
			after.bottom <= after.height + 0.5 &&
			after.bottom - after.top === 80 &&
			after.panel > before.panel,
	);
	await page.keyboard.press("ArrowUp");
	await settle(page);
	const moved = await position();
	verify("locale key navigation", moved, moved.focus === "0:02 New 3" && moved.stops.join() === "3");
}
