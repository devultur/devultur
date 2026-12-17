import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createConnection } from "node:net";
import { join } from "node:path";
import { chromium, firefox, webkit } from "playwright";
import { type Fixture, fixtures } from "./fixtures";
import { freePort, isSourceFree, port } from "./server";
import { directory, type Engine, newId, paths, revision, type Status } from "./workspace";

export const actions = [
	"click",
	"tap",
	"press",
	"attribute",
	"style",
	"resize",
	"play",
	"pause",
	"seek",
	"caption",
	"volume",
];
export const expectations = ["above-seek", "focus", "idle", "playing", "paused", "caption", "reach", "panel-scroll"];
export type Request = {
	command: string;
	engine: Engine;
	fixture?: string;
	session?: string;
	revision?: string;
	action?: string;
	ref?: string;
	name?: string;
	value?: string;
	expect?: string;
};
export type Reply = { status: Status; [name: string]: unknown };
async function doctor(engine: Engine): Promise<Reply> {
	const isAvailable = await freePort();
	const isInstalled = existsSync({ chromium, firefox, webkit }[engine].executablePath());
	return {
		status: isAvailable && isInstalled ? "pass" : "blocked",
		...revision(),
		engine,
		port,
		isAvailable,
		isInstalled,
		sourceFree: await isSourceFree(engine),
	};
}
function launch(engine: Engine, fixture: Fixture): Promise<Reply> {
	return new Promise((resolve, reject) => {
		const child = spawn(
			process.execPath,
			["--import", "tsx", join(directory, "explore.ts"), newId(), engine, fixture],
			{ cwd: directory, detached: true, stdio: ["ignore", "ignore", "ignore", "ipc"] },
		);
		const timeout = setTimeout(() => {
			child.kill("SIGTERM");
			reject(Error("Session launch timed out"));
		}, 45000);
		child.once("error", (error) => {
			clearTimeout(timeout);
			reject(error);
		});
		child.once("exit", () => {
			clearTimeout(timeout);
			reject(Error("Session exited"));
		});
		child.once("message", (reply) => {
			clearTimeout(timeout);
			if (child.connected) child.disconnect();
			child.unref();
			resolve(reply as Reply);
		});
	});
}
export async function session(input: Request): Promise<Reply> {
	if (input.command === "doctor" && !input.session) return doctor(input.engine);
	if (input.command === "launch") {
		const fixture = input.fixture ?? "default";
		if (!Object.hasOwn(fixtures, fixture)) throw Error("Unknown fixture");
		return launch(input.engine, fixture as Fixture);
	}
	const { socket } = paths(input.session ?? "");
	return new Promise((resolve, reject) => {
		const client = createConnection(socket);
		const fail = () => {
			client.destroy();
			reject(Error("Session unavailable or expired"));
		};
		client.setTimeout(20000, fail).setEncoding("utf8");
		client.once("error", fail);
		client.once("connect", () => client.write(`${JSON.stringify(input)}\n`));
		let raw = "";
		client.on("data", (chunk) => (raw += chunk));
		client.once("end", () => {
			try {
				resolve(JSON.parse(raw));
			} catch {
				fail();
			}
		});
	});
}
