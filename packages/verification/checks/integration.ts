import { observe } from "../screen";
import { settle, slot } from "../server";
import { type Check, type Context, near } from "./context";

async function panel({ page, open, verify }: Context) {
	await open("transcript");
	const values = await page.evaluate(() => {
		const box = document.querySelector("[data-slot=transcript]")!;
		const active = box.querySelector("[data-active]")!;
		const cue = getComputedStyle(box.querySelector("[data-slot=transcript-cue]:not([data-active])")!);
		const bounds = box.getBoundingClientRect();
		const line = active.getBoundingClientRect();
		return {
			text: active.textContent,
			overflow: getComputedStyle(box).overflowY,
			page: scrollY,
			scroll: box.scrollTop,
			visible: line.top >= bounds.top && line.bottom <= bounds.bottom,
			active: getComputedStyle(active).borderInlineStartColor,
			inactive: cue.borderInlineStartColor,
			selected: active.getAttribute("aria-selected"),
			display: cue.display,
		};
	});
	verify(
		"active line",
		values,
		values.overflow === "auto" &&
			values.page === 0 &&
			values.scroll > 0 &&
			values.active !== values.inactive &&
			values.visible &&
			values.selected === "true" &&
			values.display === "grid" &&
			!!values.text?.includes("Line 42"),
	);
	const observed = await observe(page, "transcript", "panel-scroll");
	verify("panel scroll", observed.values, observed.status === "pass");
	const list = page.getByRole("listbox", { name: "Transcript" });
	const position = () =>
		list.evaluate((panel) => {
			const lines = [...panel.querySelectorAll<HTMLElement>('[role="option"]')];
			return {
				stops: lines.flatMap((line, index) => (line.tabIndex >= 0 ? [index + 1] : [])),
				focus: document.activeElement instanceof HTMLElement ? lines.indexOf(document.activeElement) + 1 : 0,
				selected: lines.findIndex((line) => line.getAttribute("aria-selected") === "true") + 1,
				time: document.querySelector("output")?.textContent,
				seeks: document.querySelector("output")?.dataset.seeks,
			};
		});
	await page.keyboard.press("Tab");
	await settle(page);
	const entry = await position();
	verify(
		"tab entry",
		entry,
		entry.stops.join() === "42" &&
			entry.focus === 42 &&
			entry.selected === 42 &&
			entry.time === "41" &&
			entry.seeks === "[]",
	);
	await page.keyboard.press("ArrowDown");
	await settle(page);
	const moved = await position();
	verify(
		"move without seeking",
		moved,
		moved.stops.join() === "43" &&
			moved.focus === 43 &&
			moved.selected === 42 &&
			moved.time === "41" &&
			moved.seeks === "[]",
	);
	await page.keyboard.press("Enter");
	await settle(page);
	const chosen = await list.getByRole("option", { selected: true }).allTextContents();
	const entered = await position();
	verify(
		"keyboard seek",
		{ chosen, entered },
		chosen.length === 1 && chosen[0]?.includes("Line 43") && entered.time === "42" && entered.seeks === "[42]",
	);
}
async function agent({ open, page, verify }: Context) {
	await open("agent");
	await page.waitForFunction(() => window.player.getState()?.qualities.length === 2);
	let switches = 0;
	let selectedLevel = -1;
	for (const [action, arg] of [
		["setCaption", "es"],
		["setCaption", null],
		["setQuality", "1"],
		["setQuality", "1"],
		["setQuality", "-1"],
		["setQuality", "1.0"],
		["setQuality", "1.0"],
		["setQuality", "1"],
		["setQuality", "-1"],
		["setQuality", "auto"],
	] as const) {
		const result = await page.evaluate(
			async ([action, value]) => {
				const reply = await window.agent.act({ steps: [{ ref: "Video player", action: action!, args: [value] }] });
				const state = window.player.getState()!;
				return {
					ok: reply.ok,
					caption: state.caption,
					quality: state.quality,
					level: window.manifest.manualLevel,
					playingLevel: window.manifest.currentLevel,
					automatic: window.manifest.autoLevelEnabled,
					switches: window.manifest.switches,
					error: reply.ok ? "" : JSON.stringify(reply),
				};
			},
			[action, arg],
		);
		if (action === "setCaption") verify("caption bridge", { arg, result }, result.ok && result.caption === arg);
		else if (arg === "1.0")
			verify(
				"noncanonical quality",
				result,
				!result.ok &&
					result.quality === -1 &&
					result.level === -1 &&
					result.error.includes("-1 (automatic), 0 (360p), 1 (720p)"),
			);
		else if (arg === "auto")
			verify("quality choices", result, !result.ok && result.error.includes("0 (360p), 1 (720p)"));
		else {
			verify(
				"quality bridge",
				{ arg, result },
				result.ok &&
					result.level === Number(arg) &&
					result.quality === Number(arg) &&
					result.automatic === (Number(arg) === -1) &&
					result.playingLevel === 0,
			);
			if (Number(arg) !== selectedLevel) switches++;
			selectedLevel = Number(arg);
			verify("no redundant quality switch", result, result.switches === switches);
		}
	}
}
async function refusedPlaylist({ page, open, verify }: Context) {
	await open("agent");
	await page.waitForFunction(() => !!window.manifest);
	const result = await page.evaluate(async () => {
		window.manifest.refusePlaylist();
		const reply = await window.agent.act({
			steps: [
				{ ref: "Video player", action: "setCaption", args: ["es"] },
				{ ref: "Video player", action: "setMuted", args: [true] },
			],
		});
		const state = window.player.getState()!;
		return { ok: reply.ok, caption: state.caption, muted: state.muted, status: state.playbackError?.status };
	});
	await settle(page);
	const visible = await page.locator(slot("")).evaluate((element) => element.hasAttribute("data-error"));
	verify("agent steps after 401", { result, visible }, result.ok && result.muted && result.caption === "es");
	verify("persistent playback error", { result, visible }, result.status === 401 && visible);
}
async function webCss({ page, open, verify }: Context) {
	let width = 0;
	for (const fixture of ["default", "web"] as const) {
		await open(fixture, 352);
		const look = await page.evaluate(() => {
			const volume = document.querySelector("[data-slot=video-player-volume]")!;
			const speed = document.querySelector("[data-slot=video-player-speed-menu] [data-slot=menu-trigger]")!;
			const rect = speed.getBoundingClientRect();
			const slider = volume.querySelector("[data-slot=slider]")!;
			return {
				volume: volume.getBoundingClientRect().width,
				slider: slider.getBoundingClientRect().width,
				gap: getComputedStyle(slider).gap,
				height: rect.height,
				hit: speed.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)),
				border: getComputedStyle(volume.querySelector("[data-slot=slider-thumb]")!).borderTopWidth,
			};
		});
		verify(
			"slider",
			{ fixture, look },
			near(look.volume, look.slider) &&
				look.height === 36 &&
				look.hit &&
				look.border === "0px" &&
				(fixture === "default" || look.gap !== "normal"),
		);
		await page.getByRole("button", { name: "Playback speed: 1x" }).click();
		await page.locator("[data-slot=menu-item-indicator]").first().waitFor();
		await page.keyboard.press("ArrowDown");
		await settle(page);
		const menu = await page.evaluate(() => {
			const item = document.activeElement!;
			const style = getComputedStyle(item);
			const probe = document.createElement("span");
			probe.style.color = getComputedStyle(document.querySelector("[data-slot=video-player]")!).getPropertyValue(
				"--dvltr-focus-ring",
			);
			document.body.append(probe);
			return {
				width: document.querySelector("[data-name=video-player-menu]")!.getBoundingClientRect().width,
				mark: getComputedStyle(document.querySelector("[data-slot=menu-item-indicator]")!, "::before").content,
				item: item.getAttribute("data-slot"),
				ring: style.outlineWidth,
				color: style.outlineColor,
				expected: getComputedStyle(probe).color,
			};
		});
		if (!width) width = menu.width;
		verify(
			"menu",
			{ fixture, menu },
			menu.mark === "none" &&
				near(width, menu.width, 0.5) &&
				menu.item === "menu-radio-item" &&
				menu.ring === "2px" &&
				menu.color === menu.expected,
		);
	}
}
async function targets({ page, open, verify, engine }: Context) {
	for (const fixture of ["default", "web"] as const) {
		await open(fixture, 352);
		await page.evaluate(() => window.player.setVolume(0));
		await page.locator(`${slot("mute")}[data-muted]`).waitFor();
		const result = await page.locator(slot("mute")).evaluate((element) => {
			const rect = element.getBoundingClientRect();
			const hits = [0.25, 0.5, 0.75, 0.95].map((fraction) =>
				element.contains(document.elementFromPoint(rect.x + fraction * rect.width, rect.y + rect.height / 2)),
			);
			return { coarse: matchMedia("(pointer: coarse)").matches, hits };
		});
		verify(
			"mute target",
			{ fixture, ...result },
			(engine !== "chromium" || result.coarse) && result.hits.every(Boolean),
		);
	}
}
export const integrations: Record<string, Check> = {
	panel: { run: panel },
	agent: { run: agent },
	refusedPlaylist: { run: refusedPlaylist },
	webCss: { run: webCss },
	targets: { run: targets, touch: true },
};
