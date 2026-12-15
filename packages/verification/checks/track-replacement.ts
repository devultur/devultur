import { settle } from "../server";
import type { Context } from "./context";

function numberedTrack(count: number) {
	const stamp = (index: number) => `00:00:${String(index).padStart(2, "0")}.000`;
	const lines = Array.from(
		{ length: count },
		(_, index) => `${stamp(index)} --> ${stamp(index + 1)}\nNew ${index + 1}`,
	);
	return `WEBVTT\n\n${lines.join("\n\n")}`;
}

export async function trackReplacement({ page, open, verify }: Context) {
	const list = page.getByRole("listbox");
	const update = (name: string) =>
		page.getByRole("button", { name }).evaluate((button) => (button as HTMLButtonElement).click());
	const position = () =>
		list.evaluate((panel) => {
			const lines = [...panel.querySelectorAll<HTMLElement>('[role="option"]')];
			const focused = lines.find((line) => line.matches(":focus"));
			const item = focused?.getBoundingClientRect();
			const box = panel.getBoundingClientRect();
			return {
				count: lines.length,
				focus: focused?.textContent,
				stops: lines.flatMap((line, index) => (line.tabIndex >= 0 ? [index + 1] : [])),
				page: scrollY,
				panel: panel.scrollTop,
				height: box.height,
				top: item ? item.top - box.top : null,
				bottom: item ? item.bottom - box.top : null,
			};
		});
	await page.route("**/replacement.vtt", (route) => route.fulfill({ contentType: "text/vtt", body: numberedTrack(3) }));
	for (const chained of [true, false]) {
		let release = () => {};
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		await page.route(
			"**/short.vtt",
			async (route) => {
				await gate;
				await route.fulfill({ contentType: "text/vtt", body: numberedTrack(30) });
			},
			{ times: 1 },
		);
		await open("shorterTrack");
		await list
			.getByRole("option")
			.nth(chained ? 4 : 49)
			.focus();
		const pageTop = await page.evaluate(() => scrollY);
		try {
			await Promise.all([page.waitForRequest("**/short.vtt"), update("Shorten track")]);
			await settle(page);
			if (chained) {
				await update("Offer English only");
				await list.getByText("New 3", { exact: true }).waitFor();
			}
		} catch (error) {
			release();
			throw error;
		}
		const late = page.waitForResponse("**/short.vtt");
		release();
		await (await late).finished();
		if (!chained) await list.getByText("New 30", { exact: true }).waitFor();
		await settle(page);
		const result = await position();
		if (chained) {
			verify(
				"chained focus",
				result,
				result.count === 3 && result.focus === "0:02 New 3" && result.stops.join() === "3",
			);
			await page.keyboard.press("ArrowUp");
			await settle(page);
			const moved = await position();
			verify("recovered navigation", moved, moved.focus === "0:01 New 2" && moved.stops.join() === "2");
			continue;
		}
		verify(
			"visible recovery",
			{ pageTop, ...result },
			result.count === 30 &&
				result.focus === "0:29 New 30" &&
				result.stops.join() === "30" &&
				result.top !== null &&
				result.top >= 0 &&
				result.bottom !== null &&
				result.bottom <= result.height + 0.5 &&
				result.panel > 0 &&
				result.page === pageTop,
		);
	}
}
