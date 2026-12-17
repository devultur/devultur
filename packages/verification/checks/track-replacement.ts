import { settle } from "../server";
import type { Context } from "./context";

export function numberedTrack(count: number, offsetMs = 0) {
	const stamp = (index: number) =>
		`00:00:${String(index + Math.floor(offsetMs / 1000)).padStart(2, "0")}.${String(offsetMs % 1000).padStart(3, "0")}`;
	const lines = Array.from(
		{ length: count },
		(_, index) => `${stamp(index)} --> ${stamp(index + 1)}\nNew ${index + 1}`,
	);
	return `WEBVTT\n\n${lines.join("\n\n")}`;
}

export function transcriptControls(page: Context["page"]) {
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
	return { list, update, position };
}

export async function manualScroll({ page, open, verify }: Context) {
	for (const change of ["Append", "Edit"]) {
		await open("readingPanel");
		const { list, update, position } = transcriptControls(page);
		await list.getByRole("option").nth(3).focus();
		await list.dispatchEvent("wheel", { deltaY: 320 });
		await list.evaluate((panel) => {
			panel.scrollTop = 320;
		});
		await page.waitForTimeout(100);
		const before = await position();
		await update(change);
		await list.getByText(change === "Append" ? "Line 21" : "Corrected", { exact: true }).waitFor();
		await settle(page);
		const after = await position();
		verify(
			"manual scroll",
			{ change, before, after },
			before.panel === 320 &&
				before.focus === "0:03 Line 4" &&
				after.focus === before.focus &&
				after.count === (change === "Append" ? 21 : 20) &&
				after.panel === before.panel &&
				after.page === before.page,
		);
	}
}

export async function reusedFocus({ page, open, verify }: Context) {
	const { list, position } = transcriptControls(page);
	await page.route("**/transcript.vtt", (route) => route.fulfill({ contentType: "text/vtt", body: numberedTrack(5) }));
	await page.route("**/replacement.vtt", (route) => route.fulfill({ contentType: "text/vtt", body: numberedTrack(3) }));
	for (const shared of [true, false]) {
		await open(shared ? "sharedTracks" : "focusTracks");
		await page.evaluate(async () => {
			await window.player.cuesFor("en");
		});
		await list.getByRole("option").nth(3).focus();
		const selection = await page.evaluate((shared) => {
			const original = window.player.getState()?.cues;
			window.player.setCaption("en");
			const intermediate = window.player.getState()?.caption;
			if (!shared) window.player.setCaption("es");
			const current = window.player.getState();
			return { intermediate, locale: current?.caption, reused: current?.cues === original };
		}, shared);
		await settle(page);
		const current = await position();
		verify(
			"reused focus",
			{ shared, selection, current },
			selection.intermediate === "en" &&
				selection.locale === (shared ? "en" : "es") &&
				selection.reused &&
				current.focus === "0:03 New 4" &&
				current.stops.join() === "4",
		);
		await page.keyboard.press("ArrowUp");
		await settle(page);
		const moved = await position();
		verify("reused navigation", moved, moved.focus === "0:02 New 3" && moved.stops.join() === "3");
	}
}

export async function keyedFocus({ page, open, verify }: Context) {
	const { list, position } = transcriptControls(page);
	await page.route("**/transcript.vtt", (route) => route.fulfill({ contentType: "text/vtt", body: numberedTrack(5) }));
	for (const offsetMs of [0, 100, 1000]) {
		const fixture = offsetMs === 0 ? "focusTracks" : "keyedTracks";
		const body = numberedTrack(5, offsetMs).replaceAll(
			"New ",
			"This translated cue wraps across several lines in the narrow panel. Translation ",
		);
		await page.route("**/replacement.vtt", (route) => route.fulfill({ contentType: "text/vtt", body }), { times: 1 });
		await open(fixture);
		await page.evaluate(async () => {
			await window.player.cuesFor("en");
		});
		await list.getByRole("option").nth(3).focus();
		const before = await position();
		await page.evaluate(async () => {
			await Promise.resolve();
			window.player.setCaption("en");
		});
		await list.getByText(/Translation 4$/).waitFor();
		await settle(page);
		const after = await position();
		verify(
			"committed cue focus",
			{ offsetMs, before, after },
			before.count === 5 &&
				before.focus === "0:03 New 4" &&
				after.count === 5 &&
				!!after.focus?.endsWith("Translation 4") &&
				after.stops.join() === "4" &&
				after.top !== null &&
				after.top >= 0 &&
				after.bottom !== null &&
				after.bottom <= after.height + 0.5 &&
				after.panel > before.panel &&
				after.page === before.page,
		);
	}
}

export async function cachedFocus({ page, open, verify }: Context) {
	const { list, position } = transcriptControls(page);
	let downloads = 0;
	await page.route("**/replacement.vtt", (route) => {
		downloads++;
		return route.fulfill({
			contentType: "text/vtt",
			body: numberedTrack(3).replaceAll(
				"New ",
				"This caption wraps across several lines in a narrow transcript. It needs more space. New ",
			),
		});
	});
	await open("focusTracks");
	await page.evaluate(async () => {
		await window.player.cuesFor("en");
	});
	await list.getByRole("option").nth(4).focus();
	const before = await position();
	await page.evaluate(() => window.player.setCaption("en"));
	await list.getByText(/New 3$/).waitFor();
	await settle(page);
	const after = await position();
	verify(
		"cached line visible",
		{ downloads, before, after },
		downloads === 1 &&
			after.count === 3 &&
			after.stops.join() === "3" &&
			!!after.focus?.endsWith("New 3") &&
			after.top !== null &&
			after.top >= 0 &&
			after.bottom !== null &&
			after.bottom <= after.height + 0.5 &&
			after.panel > 0 &&
			after.page === before.page,
	);
}

export async function reconnectedFocus({ page, open, verify }: Context) {
	const { list, update, position } = transcriptControls(page);
	await page.route("**/replacement.vtt", (route) => route.fulfill({ contentType: "text/vtt", body: numberedTrack(3) }));
	for (const leave of [false, true]) {
		let release = () => {};
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		await page.route(
			"**/short.vtt",
			async (route) => {
				await gate;
				await route.continue();
			},
			{ times: 1 },
		);
		await open("focusTracks");
		await list.getByRole("option").nth(4).focus();
		try {
			await Promise.all([page.waitForRequest("**/short.vtt"), update("Start loading")]);
			await update("Disconnect");
			await settle(page);
			const held = await list.evaluate((panel) => panel === document.activeElement);
			verify("focus while detached", held, held);
			if (leave) await page.keyboard.press("Tab");
			await update("Reconnect");
			await list.getByText("New 3", { exact: true }).waitFor();
		} catch (error) {
			release();
			throw error;
		}
		const response = page.waitForResponse("**/short.vtt");
		release();
		await (await response).finished();
		await settle(page);
		const current = await position();
		const outside = await page
			.getByRole("button", { name: "Start loading" })
			.evaluate((button) => button === document.activeElement);
		if (leave) {
			verify("left during reconnect", { outside, current }, outside && !current.focus);
			continue;
		}
		verify("reconnected focus", current, current.focus === "0:02 New 3" && current.stops.join() === "3");
		await page.keyboard.press("ArrowUp");
		await settle(page);
		const moved = await position();
		verify("reconnected navigation", moved, moved.focus === "0:01 New 2" && moved.stops.join() === "2");
	}
}

export async function trackReplacement({ page, open, verify }: Context) {
	const { list, update, position } = transcriptControls(page);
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
