import { settle } from "../server";
import type { Context } from "./context";

export async function movedHandles({ page, verify }: Context) {
	const selection = page.getByRole("slider", { name: "Crop" });
	const read = (name: string) =>
		page
			.getByRole("slider", { name })
			.evaluate((element) =>
				["aria-valuemin", "aria-valuenow", "aria-valuemax"].map((key) => element.getAttribute(key)),
			);
	for (const key of ["ArrowDown", "ArrowUp"]) {
		const before = await page.evaluate(() => window.cropper.getCrop()?.y);
		await selection.press(key);
		await settle(page);
		const after = await page.evaluate(() => window.cropper.getCrop()?.y);
		const right = await read("Right edge");
		const top = await read("Top edge");
		verify(
			"moving handle ranges",
			{ key, before, after, right, top },
			before !== undefined &&
				after !== undefined &&
				(key === "ArrowDown" ? after > before : after < before) &&
				right.join() === "900,900,900" &&
				top.join() === "506,506,1600",
		);
	}
}

export async function cropCustomHandles(context: Context) {
	await context.open("cropCustomHandles");
	await context.page.getByRole("slider", { name: "Crop" }).press("r");
	await settle(context.page);
	await movedHandles(context);
}

export async function cropShort({ page, verify, open }: Context) {
	await open("cropShort", 1100);
	await page.getByRole("button", { name: "Replace photo" }).click();
	await page.waitForFunction(() => document.querySelector("img")?.naturalWidth === 810);
	await settle(page);
	const button = page.locator('[data-slot="image-cropper-confirm"]');
	const disabled = await button.isDisabled();
	verify("short replacement", { disabled }, disabled);
	await page.getByRole("slider", { name: "Bottom edge" }).press("ArrowUp");
	await settle(page);
	const { crop, events } = await page.evaluate(() => ({ crop: window.cropper.getCrop(), events: window.cropEvents }));
	const blocked = await button.isDisabled();
	verify(
		"bottom edge cancellation",
		{ crop, events, blocked },
		blocked &&
			crop?.width === 800 &&
			crop.height === 600 &&
			crop.x === 0 &&
			crop.y === 0 &&
			events.join() === "proposal:800,commit:800,cancelled:810",
	);
	await button.evaluate((node) => (node as HTMLButtonElement).click());
	await settle(page);
	const exports = await page.evaluate(() => window.cropFiles.length);
	verify("no bottom edge export", { exports }, exports === 0);
}

export async function cropRounded({ page, open, verify }: Context) {
	await open("cropRounded", 1100);
	await page.getByRole("button", { name: "Replace photo" }).click();
	await page.waitForFunction(() => document.querySelector("img")?.naturalWidth === 1010);
	const button = page.locator('[data-slot="image-cropper-confirm"]');
	const expected = "proposal:856,commit:856,cancelled:856";
	async function unchanged(action: string) {
		await settle(page);
		const { crop, events, files } = await page.evaluate(() => ({
			crop: window.cropper.getCrop(),
			events: window.cropEvents,
			files: window.cropFiles.length,
		}));
		const disabled = await button.isDisabled();
		verify(
			action,
			{ crop, events, files, disabled },
			disabled &&
				files === 0 &&
				events.join() === expected &&
				crop?.x === 72 &&
				crop.y === 59 &&
				crop.width === 856 &&
				crop.height === 482,
		);
	}
	await unchanged("rounded replacement");
	for (const name of ["Top edge", "Top left corner", "Top right corner"]) {
		await page.getByRole("slider", { name }).press("ArrowDown");
		await unchanged("rounded handle key");
	}
	const top = page.getByRole("slider", { name: "Top edge" });
	const box = await top.boundingBox();
	if (!box) throw Error("Missing top handle");
	const x = box.x + box.width / 2;
	const y = box.y + box.height / 2;
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x, y + 18, { steps: 4 });
	const dragging = await top.getAttribute("data-dragging");
	await page.mouse.up();
	verify("top handle drag", { dragging }, dragging !== null);
	await button.evaluate((node) => (node as HTMLButtonElement).click());
	await unchanged("rounded handle drag");
	await page.getByRole("slider", { name: "Crop" }).press("ArrowDown");
	await settle(page);
	const { crop, events } = await page.evaluate(() => ({ crop: window.cropper.getCrop(), events: window.cropEvents }));
	verify(
		"rounded selection move",
		{ crop, events },
		crop?.y === 60 &&
			crop.x === 72 &&
			crop.width === 856 &&
			crop.height === 482 &&
			events.join() === `${expected},proposal:856,commit:856` &&
			(await button.isEnabled()),
	);
	await button.click();
	await page.waitForFunction(() => window.cropFiles.length === 1);
	const handedOver = await page.evaluate(() => window.cropEvents);
	verify("rounded export", { handedOver }, handedOver.join() === `${expected},proposal:856,commit:856,export`);
}
