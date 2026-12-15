import type { Request } from "playwright";
import { settle } from "../server";
import type { Context } from "./context";

function access(request: Request) {
	const url = new URL(request.url());
	return { tokens: url.searchParams.getAll("token"), session: request.headers()["x-devultur-session"] };
}

function deferredResponse() {
	let release = () => {};
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	return { gate, release };
}

export async function replacedPlayer({ page, open, verify }: Context) {
	const { gate, release } = deferredResponse();
	const requests: string[] = [];
	await page.route("**/short.vtt*", async (route) => {
		const token = new URL(route.request().url()).searchParams.get("token") ?? "";
		requests.push(token);
		if (token === "replacement") return route.continue();
		await gate;
		await route.fulfill({ status: 401, body: "" });
	});
	const state = () =>
		page.evaluate(() => {
			const player = window.player.getState();
			return {
				caption: player?.caption,
				cues: player?.cues.map((cue) => cue.text),
				changes: document.querySelector("output")?.textContent,
				lines: [...document.querySelectorAll('[role="option"]')].map((line) => line.textContent),
			};
		});
	const expected = (result: Awaited<ReturnType<typeof state>>) =>
		result.caption === "es" &&
		result.cues?.join() === "Hola <b>mundo</b>" &&
		result.changes === "0" &&
		result.lines.join() === "0:00 Hola mundo";
	try {
		await Promise.all([page.waitForRequest("**/short.vtt?token=initial"), open("replacedPlayer")]);
		await Promise.all([
			page.waitForRequest("**/short.vtt?token=retry"),
			page.getByRole("button", { name: "Retry track" }).click(),
		]);
		await page.getByRole("button", { name: "Replace player" }).click();
		await page.getByRole("option").waitFor();
		const current = await state();
		verify(
			"replacement ready",
			{ requests: [...requests], current },
			requests.join() === "initial,retry,replacement" && expected(current),
		);
		const oldResponses = ["initial", "retry"].map((token) => page.waitForResponse(`**/short.vtt?token=${token}`));
		release();
		const responses = await Promise.all(oldResponses);
		await Promise.all(responses.map((response) => response.finished()));
		await settle(page);
		const after = await state();
		const statuses = responses.map((response) => response.status());
		verify("late caption refusal", { statuses, after }, statuses.join() === "401,401" && expected(after));
	} finally {
		release();
	}
}

export async function shorterTrack({ page, open, verify }: Context) {
	for (const leave of [false, true]) {
		const { gate, release } = deferredResponse();
		await page.route(
			"**/short.vtt",
			async (route) => {
				await gate;
				await route.continue();
			},
			{ times: 1 },
		);
		const list = page.getByRole("listbox");
		const options = list.getByRole("option");
		const change = page.getByRole("button", { name: "Shorten track" });
		try {
			await open("shorterTrack");
			await options.nth(1).focus();
			await Promise.all([
				page.waitForRequest("**/short.vtt"),
				change.evaluate((button) => (button as HTMLElement).click()),
			]);
			await settle(page);
			const busy = await list.getAttribute("aria-busy");
			const held = await list.evaluate((panel) => panel === document.activeElement);
			const count = await options.count();
			verify("pending focus", { held, count, busy }, held && count === 0 && busy === "true");
			if (leave) await page.keyboard.press("Tab");
		} finally {
			release();
		}
		await list.getByText("Hola mundo").waitFor();
		await settle(page);
		const line = await options.evaluateAll((items) =>
			items.map((item) => ({ focused: item === document.activeElement, tabIndex: (item as HTMLElement).tabIndex })),
		);
		const outside = await change.evaluate((button) => button === document.activeElement);
		verify(
			"replacement focus",
			{ leave, line, outside },
			line.length === 1 && line[0]?.tabIndex === 0 && line[0]?.focused === !leave && outside === leave,
		);
	}
}

export async function trackLifecycle({ page, open, verify }: Context) {
	const first = deferredResponse();
	const last = deferredResponse();
	const requests: string[] = [];
	await page.route("**/short.vtt*", async (route) => {
		const token = new URL(route.request().url()).searchParams.get("token");
		requests.push(token ?? "");
		if (token === "old") await first.gate;
		await route.fulfill({
			contentType: "text/vtt",
			body: `WEBVTT\n\n00:00.000 --> 00:02.000\n${token === "fresh" ? "Current" : "Old"}\n`,
		});
	});
	await page.route("**/long.vtt*", async (route) => {
		await last.gate;
		await route.continue();
	});
	const button = (name: string) => page.getByRole("button", { name, exact: true });
	const panel = page.getByRole("listbox");
	const options = panel.getByRole("option");
	try {
		await Promise.all([page.waitForRequest("**/short.vtt*"), open("trackLifecycle")]);
		await button("Remove and renew").click();
		await button("Restore track").click();
		await panel
			.getByText("Current")
			.waitFor({ timeout: 2000 })
			.catch(() => {});
		const early = await options.allTextContents();
		const late = page.waitForResponse((response) => response.url().includes("short.vtt?token=old"));
		first.release();
		await (await late).finished();
		await settle(page);
		const visible = await options.allTextContents();
		verify(
			"restore after renewal",
			{ requests: [...requests], early, visible },
			requests.join() === "old,fresh" && early.join() === "0:00 Current" && visible.join() === early.join(),
		);

		await options.first().focus();
		const focusedLine = await options.first().elementHandle();
		// Trigger the app's label update without moving focus onto its button.
		await button("Rename track").evaluate((element) => (element as HTMLButtonElement).click());
		await settle(page);
		const label = await page.evaluate(() => window.player.getState()?.captions[0]?.label);
		const focused = await panel.locator(":focus").allTextContents();
		const sameLine = await focusedLine.evaluate((line) => line === document.activeElement && line.isConnected);
		verify(
			"retain line focus",
			{ label, focused, sameLine, requests: [...requests] },
			label === "Español" && sameLine && focused.join() === "0:00 Current" && requests.length === 2,
		);

		await Promise.all([page.waitForRequest("**/long.vtt*"), button("Load another file").click()]);
		const pending = await panel.getAttribute("aria-busy");
		await button("Detach player").click();
		await settle(page);
		const busy = await panel.getAttribute("aria-busy");
		const response = page.waitForResponse("**/long.vtt*");
		last.release();
		await (await response).finished();
		await settle(page);
		const loading = await panel.getAttribute("data-loading");
		const remaining = await options.allTextContents();
		verify(
			"detached loading",
			{ pending, busy, loading, remaining },
			pending === "true" && busy === null && loading === null && remaining.length === 0,
		);
	} finally {
		first.release();
		last.release();
	}
}

export async function linkedTracks({ page, open, verify }: Context) {
	const initial: Request[] = [];
	page.on("request", (request) => {
		if (new URL(request.url()).pathname === "/short.vtt") initial.push(request);
	});
	const attempts: string[] = [];
	await page.route("**/refused.vtt*", (route) => {
		const token = new URL(route.request().url()).searchParams.get("token") ?? "";
		attempts.push(token);
		if (token !== "renewed") return route.fulfill({ status: 401, body: "" });
		return route.fulfill({ contentType: "text/vtt", body: "WEBVTT\n\n00:00.000 --> 00:02.000\nRestored\n" });
	});
	await page.route("https://captions.example.invalid/**", (route) =>
		route.fulfill({
			headers: { "Access-Control-Allow-Origin": "*" },
			contentType: "text/vtt",
			body: "WEBVTT\n\n00:00.000 --> 00:02.000\nCiao\n",
		}),
	);
	await open("linkedTracks");
	const panel = page.getByRole("listbox", { name: "Transcript" });
	const options = panel.getByRole("option");
	await panel.getByText("Hola mundo").waitFor();
	const credentials = initial.map(access);
	verify(
		"one current token",
		credentials,
		credentials.length === 1 && credentials[0]?.tokens.join(",") === "fresh" && credentials[0]?.session === "session",
	);

	const [request, lines] = await Promise.all([
		page.waitForRequest((req) => new URL(req.url()).pathname === "/external.vtt" && req.method() === "GET"),
		page.evaluate(async () => (await window.player.cuesFor("it"))?.map((cue) => cue.text)),
	]);
	const external = access(request);
	verify(
		"external track",
		{ external, lines },
		external.tokens.length === 0 && external.session === undefined && lines?.join() === "Ciao",
	);

	const { gate, release } = deferredResponse();
	await page.route("**/long.vtt*", async (route) => {
		await gate;
		await route.continue();
	});
	try {
		await page.getByRole("button", { name: "English lines" }).click();
		await page.locator('[data-slot="transcript"][aria-busy="true"]').waitFor({ state: "attached" });
		const pending = await options.allTextContents();
		verify("pending lines", pending, pending.length === 0);
	} finally {
		release();
	}
	await panel.getByText(/Primera línea/).waitFor();
	await page.getByRole("button", { name: "Spanish lines" }).click();
	await panel.getByText("Hola mundo").waitFor();
	const [denied] = await Promise.all([
		page.waitForResponse((response) => new URL(response.url()).pathname === "/refused.vtt"),
		page.getByRole("button", { name: "Replace lesson" }).click(),
	]);
	const status = denied.status();
	await page.waitForFunction(() => window.player.getState()?.caption === null);
	await settle(page);
	const remaining = await options.allTextContents();
	const busy = await panel.getAttribute("aria-busy");
	verify("refused replacement", { status, remaining, busy }, status === 401 && !busy && remaining.length === 0);
	await page.getByRole("button", { name: "Renew access" }).click();
	await panel
		.getByText("Restored")
		.waitFor({ timeout: 2000 })
		.catch(() => {});
	const restored = await options.allTextContents();
	verify(
		"renewed track",
		{ attempts, restored },
		attempts.join() === "fresh,renewed" && restored.join() === "0:00 Restored",
	);
}
