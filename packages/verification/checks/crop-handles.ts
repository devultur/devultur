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
