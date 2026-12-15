import type { Request } from "playwright";
import { settle } from "../server";
import type { Context } from "./context";

function access(request: Request) {
	const url = new URL(request.url());
	return { tokens: url.searchParams.getAll("token"), session: request.headers()["x-devultur-session"] };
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

	let release = () => {};
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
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
