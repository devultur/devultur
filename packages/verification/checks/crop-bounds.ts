import { settle } from "../server";
import type { Context } from "./context";
import { boundaryRelease, keyBeforeDrag } from "./crop-boundary";
import { cropDrag } from "./crop-drag";
import { cropCustomHandles, cropRounded, cropShort, cropTouch, movedHandles } from "./crop-handles";
import { cropOwnerPress, cropRootRender, unmountCrop } from "./crop-lifecycle";

const confirm = '[data-slot="image-cropper-confirm"]';
const turns = {
	cropTurn: { width: 300, height: 169, x: 0, availableHeight: 400 },
	cropTurnWide: { width: 900, height: 506, x: 0, availableHeight: 1600 },
	cropTurnOdd: { width: 601, height: 338, x: 0, availableHeight: 800 },
	cropRestoreFree: { width: 600, height: 640, x: 0, availableHeight: 800 },
	cropTurnFree: { width: 550, height: 640, x: 25, availableHeight: 800 },
};

function turn(fixture: keyof typeof turns, reason?: "drag" | "pinch") {
	return async (context: Context) => {
		const { page, open, verify } = context;
		await open(fixture);
		if (reason) await page.evaluate((reason) => window.cropper.rotate(1, { reason }), reason);
		else await page.locator('[data-slot="image-cropper-selection"]').press("r");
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
		if (fixture === "cropTurnWide") await movedHandles(context);
		await page.locator(confirm).click();
		await page.waitForFunction(() => window.cropEvents.length > 0);
		const events = await page.evaluate(() => window.cropEvents);
		if (fixture !== "cropTurnFree") {
			verify("turned minimum", { events }, events.join() === "too_small");
			if (fixture === "cropTurnOdd" || fixture === "cropRestoreFree")
				await restoreOrientation(context, fixture === "cropRestoreFree");
			return;
		}
		const output = await outputSize(page);
		verify(
			"free export",
			{ events, output },
			events.join() === "crop" && output?.width === 96 && output.height === 112,
		);
	};
}

function outputSize(page: Context["page"]) {
	return page.evaluate(async () => {
		const [file] = window.cropFiles;
		if (!file) return null;
		const image = new Image();
		image.src = URL.createObjectURL(file);
		try {
			await image.decode();
			const canvas = document.createElement("canvas");
			const context = canvas.getContext("2d")!;
			context.drawImage(image, 0, 0);
			return {
				width: image.naturalWidth,
				height: image.naturalHeight,
				boundary: image.naturalWidth === 640 ? [...context.getImageData(109, 12, 2, 1).data] : undefined,
			};
		} finally {
			URL.revokeObjectURL(image.src);
		}
	});
}

async function restoreOrientation({ page, verify }: Context, isFree: boolean) {
	await page.evaluate(() => window.cropper.setCrop({ x: 100, y: 100, width: 320, height: 180, rotation: 0 }));
	await settle(page);
	const crop = await page.evaluate(() => window.cropper.getCrop());
	const minimum = await page.getByRole("slider", { name: "Left edge" }).getAttribute("aria-valuemin");
	verify(
		"restored orientation",
		{ crop, minimum },
		crop?.rotation === 0 && crop.width === 640 && crop.height === (isFree ? 180 : 360) && minimum === "640",
	);
	verify("restored position", crop, crop?.x === 100 && crop.y === 100);
	await page.locator(confirm).click();
	await page.waitForFunction(() => window.cropEvents.length > 1);
	const events = await page.evaluate(() => window.cropEvents);
	const output = await outputSize(page);
	verify(
		"restored export",
		{ events, output },
		events.join() === "too_small,crop" && output?.width === 640 && output.height === (isFree ? 180 : 360),
	);
	// At native scale the edge at x=210 must fall between pixels 109 and 110.
	verify("exported origin", output, output?.boundary?.join() === "255,0,0,255,0,0,255,255");
}

async function cropMinimum({ page, open, verify }: Context) {
	await open("cropMinimum");
	await page.getByRole("button", { name: "Replace photo" }).click();
	await page.waitForFunction(() => window.cropEvents.length >= 4);
	await settle(page);
	const { crop, events } = await page.evaluate(() => ({ crop: window.cropper.getCrop(), events: window.cropEvents }));
	verify(
		"replacement minimum",
		{ crop, events },
		crop?.width === 655 && events.join() === "proposal:654,commit:654,proposal:655,commit:655",
	);
	await page.locator(confirm).click();
	await page.waitForFunction(() => window.cropEvents.length > 4);
	const output = await outputSize(page);
	verify("replacement export", output, output?.width === 655 && output.height === 368);
}

async function cropAlternative({ page, open, verify }: Context) {
	await open("cropAlternative");
	await page.getByRole("button", { name: "Replace photo" }).click();
	await page.waitForFunction(() => document.querySelector("img")?.naturalWidth === 400);
	await settle(page);
	const { crop, events } = await page.evaluate(() => ({ crop: window.cropper.getCrop(), events: window.cropEvents }));
	const enabled = await page.locator(confirm).isEnabled();
	verify(
		"alternative selection",
		{ crop, events, enabled },
		enabled &&
			crop?.x === 11 &&
			crop.y === 22 &&
			crop.width === 160 &&
			crop.height === 160 &&
			events.join() === "image-load:640,imperative:160",
	);
	await page.locator(confirm).click();
	await page.waitForFunction(() => window.cropFiles.length === 1);
	const output = await outputSize(page);
	verify("alternative export", output, output?.width === 160 && output.height === 160);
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

function minimumEdge(side: "Left" | "Right", pinned = false) {
	return async ({ page, open, verify }: Context) => {
		// At phone widths a keyboard step can cover multiple source pixels.
		await open(pinned ? "cropPinned" : "cropEdges", 1100);
		if (pinned) await page.getByRole("button", { name: "Move to top" }).click();
		const button = page.locator(confirm);
		const edge = page.getByRole("slider", { name: `${side} edge` });
		const key = side === "Left" ? "ArrowRight" : "ArrowLeft";
		const accepted = "proposal:854,commit:854";
		const initial = pinned ? `${accepted},${accepted}` : accepted;
		const cancelled = `${initial},cancelled:854`;
		for (const phase of pinned ? ["cancelled"] : ["active", "cancelled"]) {
			if (phase === "cancelled") {
				await page.getByRole("button", { name: "Replace photo" }).click();
				await page.waitForFunction(() => document.querySelector("img")?.naturalWidth === 1010);
				await settle(page);
				const disabled = await button.isDisabled();
				verify("replacement disabled", { disabled }, disabled);
			}
			for (let step = 0; step < 4; step++) await edge.press(key);
			await settle(page);
			const { crop, events } = await page.evaluate(() => ({
				crop: window.cropper.getCrop(),
				events: window.cropEvents,
			}));
			const disabled = await button.isDisabled();
			const minimum = await edge.getAttribute("aria-valuemin");
			const atMinimum =
				minimum === "854" &&
				crop?.width === 854 &&
				crop.height === 480 &&
				crop.x === 73 &&
				crop.y === (pinned ? 0 : 60);
			if (phase === "active") {
				verify(
					"minimum position",
					{ side, crop, events, disabled, minimum },
					atMinimum && events.join() === initial && !disabled,
				);
				continue;
			}
			verify(
				"minimum cancellation",
				{ side, crop, events, disabled, minimum },
				atMinimum && events.join() === cancelled && disabled,
			);
		}
		await button.evaluate((node) => (node as HTMLButtonElement).click());
		await settle(page);
		const exported = await page.evaluate(() => window.cropFiles.length);
		verify("no stale export", { exported }, exported === 0);
		const expectedWidth = pinned ? 854 : 855;
		await page.getByRole("slider", { name: pinned ? "Crop" : "Right edge" }).press("ArrowRight");
		await settle(page);
		const { events, crop } = await page.evaluate(() => ({ events: window.cropEvents, crop: window.cropper.getCrop() }));
		verify(
			"accepted edit",
			{ events, crop },
			crop?.x === (pinned ? 74 : 73) &&
				events.join() === `${cancelled},proposal:${expectedWidth},commit:${expectedWidth}` &&
				(await button.isEnabled()),
		);
		await button.click();
		await page.waitForFunction(() => window.cropFiles.length === 1);
		const output = await outputSize(page);
		verify("accepted edge export", output, output?.width === expectedWidth && output.height === (pinned ? 480 : 481));
	};
}

export const cropBoundsChecks = {
	cropRootRender: { run: cropRootRender },
	cropOwnerPress: { run: cropOwnerPress },
	cropUnmount: { run: unmountCrop("cropUnmount") },
	cropFrozenUnmount: { run: unmountCrop("cropFrozenUnmount") },
	cropRejectOrigin: { run: boundaryRelease("cropRejectOrigin") },
	cropDirectBoundary: { run: boundaryRelease("cropSaved") },
	cropFrozenBoundary: { run: boundaryRelease("cropFrozen") },
	cropSdkHandle: { run: keyBeforeDrag("cropSdkHandle") },
	cropSdkSelection: { run: keyBeforeDrag("cropSdkSelection") },
	cropPressed: { run: keyBeforeDrag("cropSaved") },
	cropFrozenPress: { run: keyBeforeDrag("cropFrozen") },
	cropTouch: { run: cropTouch },
	cropRotateDrag: { run: turn("cropTurnFree", "drag") },
	cropRotatePinch: { run: turn("cropTurnFree", "pinch") },
	cropStepped: { run: cropDrag("cropStepped") },
	cropSaved: { run: cropDrag("cropSaved") },
	cropFrozen: { run: cropDrag("cropFrozen") },
	cropDrag: { run: cropDrag("cropRounded") },
	cropDragScaled: { run: cropDrag("cropHalfPixel") },
	cropCustomHandles: { run: cropCustomHandles },
	cropRounded: { run: cropRounded("cropRounded") },
	cropHalfPixel: { run: cropRounded("cropHalfPixel") },
	cropShort: { run: cropShort },
	cropPinnedLeft: { run: minimumEdge("Left", true) },
	cropPinnedRight: { run: minimumEdge("Right", true) },
	cropLeftEdge: { run: minimumEdge("Left") },
	cropRightEdge: { run: minimumEdge("Right") },
	cropRestoreFree: { run: turn("cropRestoreFree") },
	cropMinimum: { run: cropMinimum },
	cropAlternative: { run: cropAlternative },
	cropTurnOdd: { run: turn("cropTurnOdd") },
	cropCancelled: { run: cropCancelled },
	cropTurn: { run: turn("cropTurn") },
	cropTurnWide: { run: turn("cropTurnWide") },
	cropTurnFree: { run: turn("cropTurnFree") },
};
