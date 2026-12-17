import { mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import type { Browser } from "playwright";
import { cleanup } from "./cleanup";
import type { Fixture } from "./fixtures";
import { observeRequest, sessionAction } from "./observation";
import { control, observe } from "./screen";
import { isSourceFree, openFixture, playbackGap, serve, startBrowser } from "./server";
import type { Reply, Request } from "./session";
import { type Engine, message, overall, paths, type Result, revision, save } from "./workspace";

const [session, engine, fixture] = process.argv.slice(2) as [string, Engine, Fixture];
const { temporary, socket } = paths(session);
const version = revision();
const results: Result[] = [];
const actions: ReturnType<typeof sessionAction>[] = [];
const sourceFree = await isSourceFree(engine);
const hasMedia =
	!sourceFree &&
	!fixture.startsWith("sound") &&
	!fixture.startsWith("crop") &&
	![
		"stepBatch",
		"stepBox",
		"stepFrame",
		"agent",
		"uploads",
		"transcript",
		"readingPanel",
		"frameTranscript",
		"frameClock",
	].includes(fixture);
let browser: Browser | undefined;
let server: Awaited<ReturnType<typeof serve>> | undefined;
let idle: NodeJS.Timeout;
let isClosing = false;
const info = { session, engine, fixture, ...version, hasMedia };
function record(reason?: string) {
	save(session, {
		...info,
		run: session,
		selection: { fixture, engine },
		status: overall(results.map((result) => result.status)),
		actions,
		results,
		reason,
	});
}
const listener = createServer();
async function close(reason: string) {
	if (isClosing) return;
	isClosing = true;
	clearTimeout(idle);
	listener.close();
	const issues: Result[] = [];
	await cleanup(engine, "browser", () => browser?.close(), issues);
	await cleanup(engine, "server", () => server?.close(), issues);
	await cleanup(engine, "session directory", () => rmSync(temporary, { recursive: true, force: true }), issues);
	results.push(...issues);
	record(reason);
	return issues;
}
function refresh() {
	clearTimeout(idle);
	idle = setTimeout(() => void close("expired"), 15 * 60_000);
}
async function launch() {
	mkdirSync(temporary, { mode: 0o700 });
	server = await serve();
	browser = await startBrowser(engine);
	const page = await browser.newPage({ hasTouch: true, reducedMotion: "reduce" });
	page.setDefaultTimeout(7000);
	await openFixture(page, fixture, 640, hasMedia);
	const screen = control(page, fixture);
	async function dispatch(input: Request): Promise<Reply> {
		if (input.command === "cleanup") {
			const issues = await close("cleanup");
			if (issues?.length) return { status: "blocked", session, cleaned: false, issues };
			return { status: "pass", session, cleaned: true };
		}
		if (page.isClosed() || !browser?.isConnected()) throw Error("Browser unavailable");
		if (revision().source !== version.source) throw Error("Source changed. Launch a fresh session.");
		if (input.command === "doctor") return { ...info, status: "pass" };
		if (input.command === "observe") {
			if (!hasMedia && ["playing", "paused", "idle"].includes(input.expect ?? ""))
				throw Error(sourceFree ? playbackGap : "No video source");
			return observe(page, fixture, input.expect);
		}
		if (input.command === "drive" && !hasMedia && ["play", "pause", "seek"].includes(input.action ?? ""))
			throw Error(sourceFree ? playbackGap : "No video source");
		if (!["snapshot", "drive"].includes(input.command)) throw Error("Unknown command");
		const reply = await screen(input);
		if (input.command === "drive" && reply.status === "pass") {
			actions.push(sessionAction(input));
			record();
		}
		return reply;
	}
	async function respond(line: string) {
		const input: Request = JSON.parse(line);
		if (input.command !== "observe") return dispatch(input);
		const { reply, result } = await observeRequest({ ...input, engine }, fixture, dispatch);
		results.push(result);
		record();
		return reply;
	}
	let pending = Promise.resolve();
	listener.on("connection", (client) => {
		client.setEncoding("utf8").setTimeout(20000, () => client.destroy());
		client.on("error", () => client.destroy());
		let line = "";
		client.on("data", (chunk) => {
			line += chunk;
			if (!line.includes("\n")) return;
			client.pause();
			pending = pending.then(async () => {
				if (isClosing) {
					client.destroy();
					return;
				}
				refresh();
				const reply = await respond(line).catch((error) => ({ status: "blocked", reason: message(error) }));
				client.end(JSON.stringify(reply));
			});
		});
	});
	await new Promise<void>((resolve, reject) => {
		listener.once("error", reject);
		listener.listen(socket, resolve);
	});
	record();
	refresh();
	process.send?.({ ...info, status: "pass" });
}
process.once("SIGTERM", () => void close("terminated"));
process.once("SIGINT", () => void close("interrupted"));
try {
	await launch();
} catch (error) {
	await close("launch failed");
	process.send?.({ status: "blocked", reason: message(error) });
}
