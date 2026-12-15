import { settle } from "../server";
import type { Context } from "./context";

const confirm = '[data-slot="image-cropper-confirm"]';
const turns = {
	cropTurn: { width: 300, height: 169, x: 0, availableHeight: 400 },
	cropTurnWide: { width: 900, height: 506, x: 0, availableHeight: 1600 },
	cropTurnFree: { width: 550, height: 640, x: 25, availableHeight: 800 },
};

function turn(fixture: keyof typeof turns) {
	return async ({ page, open, verify }: Context) => {
		await open(fixture);
		await page.locator('[data-slot="image-cropper-selection"]').press("r");
		await settle(page);
		const crop = await page.evaluate(() => window.cropper.getCrop());
		const target = turns[fixture];
		verify(
			"rotated selection",
			{ crop, target },
			crop?.rotation === 90 &&
				crop.width === target.width &&
				crop.height === target.height &&
				crop.x === target.x &&
				crop.y >= 0 &&
				crop.y + crop.height <= target.availableHeight,
		);
		const limits = await page.getByRole("slider").evaluateAll((sliders) =>
			sliders.map((element) => ({
				min: Number(element.getAttribute("aria-valuemin")),
				now: Number(element.getAttribute("aria-valuenow")),
				max: Number(element.getAttribute("aria-valuemax")),
			})),
		);
		verify(
			"reachable handles",
			limits,
			limits.length === 9 && limits.every(({ min, now, max }) => min <= now && now <= max),
		);
		await page.locator(confirm).click();
		await page.waitForFunction(() => window.cropEvents.length > 0);
		const events = await page.evaluate(() => window.cropEvents);
		if (fixture !== "cropTurnFree") {
			verify("turned minimum", { events }, events.join() === "too_small");
			return;
		}
		const output = await page.evaluate(async () => {
			const [file] = window.cropFiles;
			if (!file) return null;
			const image = new Image();
			image.src = URL.createObjectURL(file);
			try {
				await image.decode();
				return { width: image.naturalWidth, height: image.naturalHeight };
			} finally {
				URL.revokeObjectURL(image.src);
			}
		});
		verify(
			"free export",
			{ events, output },
			events.join() === "crop" && output?.width === 96 && output.height === 112,
		);
	};
}

async function cropCancelled({ open, page, verify }: Context) {
	await open("cropCancelled");
	const button = page.locator(confirm);
	const next = page.getByRole("button", { name: "Next photo" });
	const initial = await button.isDisabled();
	verify("cancel initial", { initial }, initial);
	const expected = ["cancelled:128", "accepted:128", "commit:image-load:128"];
	for (const phase of [1, 2, 3, 4]) {
		await next.click();
		await page.waitForFunction((phase) => {
			const image = document.querySelector("img");
			return (
				image?.complete &&
				image.naturalWidth > 0 &&
				(phase === 3 ? image.src.startsWith("data:") : image.src.endsWith(`phase=${phase}`))
			);
		}, phase);
		await settle(page);
		const disabled = await button.isDisabled();
		const events = await page.evaluate(() => window.cropEvents);
		if (phase === 1) {
			verify("accept replacement", { disabled, events }, !disabled && events.join() === expected.join());
			continue;
		}
		const proposedWidth = phase === 2 ? 128 : phase === 3 ? 192 : 72;
		expected.push(`cancelled:${proposedWidth}`);
		verify(
			"replacement proposals",
			{ events, expected: [...expected] },
			events.filter((item) => !item.startsWith("commit:")).join() ===
				expected.filter((item) => !item.startsWith("commit:")).join(),
		);
		verify("cancel replacement", { disabled, events }, disabled);
		await button.evaluate((node) => (node as HTMLButtonElement).click());
		await settle(page);
		const recorded = await page.evaluate(() => window.cropEvents);
		verify("cancelled commit", { recorded }, recorded.join() === expected.join());
	}
}

export const cropBoundsChecks = {
	cropCancelled: { run: cropCancelled },
	cropTurn: { run: turn("cropTurn") },
	cropTurnWide: { run: turn("cropTurnWide") },
	cropTurnFree: { run: turn("cropTurnFree") },
};
