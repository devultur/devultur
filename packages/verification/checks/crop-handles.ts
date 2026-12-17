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

export const roundedCases = {
	cropRounded: { x: 72, y: 59, width: 856, height: 482, replacementWidth: 1010, step: 1 },
	cropHalfPixel: { x: 60, y: 146, width: 1080, height: 608, replacementWidth: 1210, step: 2 },
};

export function cropRounded(fixture: keyof typeof roundedCases) {
	return async ({ page, open, verify }: Context) => {
		const target = roundedCases[fixture];
		await open(fixture, 1100);
		await page.getByRole("button", { name: "Replace photo" }).click();
		await page.waitForFunction(
			(width) => document.querySelector("img")?.naturalWidth === width,
			target.replacementWidth,
		);
		const button = page.locator('[data-slot="image-cropper-confirm"]');
		const accepted = `proposal:${target.width},commit:${target.width}`;
		const expected = `${accepted},cancelled:${target.width}`;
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
					crop?.x === target.x &&
					crop.y === target.y &&
					crop.width === target.width &&
					crop.height === target.height,
			);
		}
		await unchanged("rounded replacement");
		for (const name of ["Top edge", "Top left corner", "Top right corner"]) {
			await page.getByRole("slider", { name }).press("ArrowDown");
			await unchanged("rounded handle key");
		}
		const top = page.getByRole("slider", { name: "Top edge" });
		const minimum = await top.getAttribute("aria-valuemin");
		const height = await top.getAttribute("aria-valuenow");
		verify("rounded height", { minimum, height }, minimum === String(target.height) && height === minimum);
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
			crop?.y === target.y + target.step &&
				crop.x === target.x &&
				crop.width === target.width &&
				crop.height === target.height &&
				events.join() === `${expected},${accepted}` &&
				(await button.isEnabled()),
		);
		await button.click();
		await page.waitForFunction(() => window.cropFiles.length === 1);
		const handedOver = await page.evaluate(() => window.cropEvents);
		verify("rounded export", { handedOver }, handedOver.join() === `${expected},${accepted},export`);
	};
}

export async function cropTouch({ page, open, verify }: Context) {
	await open("cropRounded", 1100);
	await page.getByRole("button", { name: "Replace photo" }).click();
	await page.waitForFunction(() => document.querySelector("img")?.naturalWidth === 1010);
	await settle(page);
	const edge = page.getByRole("slider", { name: "Top edge" });
	const button = page.locator('[data-slot="image-cropper-confirm"]');
	const box = await edge.boundingBox();
	if (!box) throw Error("Missing top handle");
	const x = box.x + box.width / 2;
	const y = box.y + box.height / 2;
	const first = { pointerType: "touch", pointerId: 11, isPrimary: true, button: 0, buttons: 1, clientX: x, clientY: y };
	const second = { ...first, pointerId: 12, isPrimary: false, clientX: x + 60, clientY: y + 30 };
	const expected = ["proposal:856", "commit:856", "cancelled:856"];
	for (const gesture of ["parallel", "return", "release"]) {
		await edge.dispatchEvent("pointerdown", first);
		await edge.dispatchEvent("pointerdown", second);
		const moved = gesture === "parallel" ? { ...first, clientX: x + 18 } : { ...first, clientY: y - 18 };
		await edge.dispatchEvent("pointermove", moved);
		await settle(page);
		const preview = await page.evaluate(() => window.cropper.getCrop());
		const dragging = await edge.getAttribute("data-dragging");
		verify(
			"touch preview",
			{ gesture, preview, dragging },
			dragging !== null &&
				!!preview &&
				(gesture === "parallel" ? preview.width === 856 && preview.y === 59 : preview.width > 856 && preview.y < 59),
		);
		if (gesture === "return") {
			expected.push(`proposal:${preview?.width}`, "proposal:856");
			await edge.dispatchEvent("pointermove", first);
			await settle(page);
		}
		await edge.dispatchEvent("pointerup", { ...(gesture === "return" ? first : moved), buttons: 0 });
		await edge.dispatchEvent("pointerup", { ...second, buttons: 0 });
		await settle(page);
		const { crop, events, files } = await page.evaluate(() => ({
			crop: window.cropper.getCrop(),
			events: window.cropEvents,
			files: window.cropFiles.length,
		}));
		const disabled = await button.isDisabled();
		if (gesture === "release") {
			expected.push(`proposal:${preview?.width}`, `commit:${preview?.width}`);
			verify(
				"touch commit",
				{ crop, events, disabled },
				!disabled && crop?.width === preview?.width && events.join() === expected.join(),
			);
			await button.click();
			await page.waitForFunction(() => window.cropFiles.length === 1);
			const exported = await page.evaluate(() => window.cropEvents);
			verify("touch export", { exported }, exported.join() === [...expected, "export"].join());
			break;
		}
		verify(
			"touch cancellation",
			{ gesture, crop, events, files, disabled },
			disabled &&
				files === 0 &&
				events.join() === expected.join() &&
				crop?.width === 856 &&
				crop.height === 482 &&
				crop.x === 72 &&
				crop.y === 59,
		);
		await button.evaluate((node) => (node as HTMLButtonElement).click());
		await settle(page);
		const count = await page.evaluate(() => window.cropFiles.length);
		verify("no cancelled touch export", { gesture, count }, count === 0);
	}
}
