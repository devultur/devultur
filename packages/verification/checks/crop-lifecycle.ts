import { settle } from "../server";
import type { Context } from "./context";

async function snapshot(page: Context["page"]) {
	return page.evaluate(() => ({
		crop: window.cropper.getCrop(),
		published: window.savedCrop,
		frozen: Object.isFrozen(window.savedCrop),
		events: window.cropEvents,
	}));
}

async function press(page: Context["page"]) {
	const selection = page.getByRole("slider", { name: "Crop" });
	const box = await selection.boundingBox();
	if (!box) throw Error("Missing selection");
	const x = box.x + box.width / 2;
	const y = box.y + box.height / 2;
	await page.mouse.move(x, y);
	await page.mouse.down();
	await settle(page);
	return { x, y };
}

export function unmountCrop(fixture: "cropUnmount" | "cropFrozenUnmount") {
	return async ({ page, open, verify }: Context) => {
		await open(fixture, 1100);
		if (fixture === "cropUnmount") {
			await page.getByRole("button", { name: "Replace photo" }).click();
			await page.waitForFunction(() => document.querySelector("img")?.naturalWidth === 880);
			await settle(page);
		}
		const original = await snapshot(page);
		const { x, y } = await press(page);
		await page.mouse.move(x - 45, y, { steps: 4 });
		await settle(page);
		const preview = await snapshot(page);
		verify(
			"active before unmount",
			{ original, preview },
			original.published?.x === 100 && !!preview.crop && preview.crop.x < 80 && preview.events.join() === "commit:100",
		);
		await page.getByRole("button", { name: "Unmount" }).evaluate((node) => (node as HTMLButtonElement).click());
		await page.getByText("Unmounted").waitFor();
		await settle(page);
		await page.mouse.up();
		const released = await snapshot(page);
		verify(
			"unmounted rectangle",
			released,
			released.frozen === (fixture === "cropFrozenUnmount") &&
				released.events.join() === "commit:100" &&
				JSON.stringify(released.published) === JSON.stringify(original.published),
		);
	};
}

export async function cropOwnerPress({ page, open, verify }: Context) {
	await open("cropOwnerPress", 1100);
	for (const finish of ["return", "Escape"]) {
		const { x, y } = await press(page);
		const down = await snapshot(page);
		const expected = finish === "return" ? 120 : 100;
		verify("owner press", down, down.crop?.x === expected && down.published?.x === expected && down.frozen);
		await page.mouse.move(x - 45, y, { steps: 4 });
		await settle(page);
		const preview = await snapshot(page);
		verify("owner preview", preview, !!preview.crop && preview.crop.x < expected);
		if (finish === "return") await page.mouse.move(x, y, { steps: 4 });
		else await page.keyboard.press("Escape");
		await page.mouse.up();
		await settle(page);
		const result = await snapshot(page);
		verify(
			"owner drag origin",
			{ finish, down, result },
			result.crop?.x === expected &&
				JSON.stringify(result.published) === JSON.stringify(down.published) &&
				result.events.join() === down.events.join(),
		);
	}
}
