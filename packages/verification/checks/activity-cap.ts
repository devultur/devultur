import { settle, slot } from "../server";
import type { Context } from "./context";

export async function activityCap({ open, page, verify }: Context) {
	for (const scenario of ["return", "expiry", "new source"] as const) {
		await open("soundActivityCap");
		const hidden = await page.evaluate(() => {
			window.player.setVolume(0.4);
			return {
				hidden: document.querySelector("video")!.getClientRects().length === 0,
				levels: window.sound.volumeRequests.map(({ level }) => level),
				requests: window.sound.muted.length,
			};
		});
		verify("nested cap applied", hidden, hidden.hidden && hidden.levels.join() === "0.4,0.2");
		verify("no unmute while hidden", hidden, hidden.requests === 0);
		if (scenario === "expiry") await page.waitForTimeout(1100);
		if (scenario === "new source") await page.evaluate(() => window.sound.replace());
		await page.evaluate(() => window.sound.reveal());
		await page.locator(slot("")).waitFor({ state: "visible" });
		await settle(page);
		const state = await page.evaluate(() => {
			const video = document.querySelector("video")!;
			return { volume: video.volume, muted: video.muted, requests: window.sound.muted };
		});
		const shouldMute = scenario !== "return";
		verify(
			"capped return",
			{ scenario, state },
			Math.abs(state.volume - 0.2) < 0.00001 &&
				state.muted === shouldMute &&
				(shouldMute ? state.requests.length === 0 : state.requests.length === 1 && state.requests[0] === false),
		);
	}
}
