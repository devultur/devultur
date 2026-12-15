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

const roundedCases = {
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

const saved = { x: 100, y: 60, width: 800, height: 480, replacementWidth: 880 };
const dragCases = { ...roundedCases, cropSaved: saved, cropFrozen: saved };
export function cropDrag(fixture: keyof typeof dragCases) {
	return async ({ page, open, verify }: Context) => {
		const target = dragCases[fixture];
		const smaller = target === saved;
		await open(fixture, 1100);
		await page.getByRole("button", { name: "Replace photo" }).click();
		await page.waitForFunction(
			(width) => document.querySelector("img")?.naturalWidth === width,
			target.replacementWidth,
		);
		await settle(page);
		const top = page.getByRole("slider", { name: "Top edge" });
		const button = page.locator('[data-slot="image-cropper-confirm"]');
		const snapshot = async () => ({
			...(await page.evaluate(() => ({
				crop: window.cropper.getCrop(),
				savedCrop: window.savedCrop,
				frozen: Object.isFrozen(window.savedCrop),
				commits: window.cropEvents.filter((event) => event.startsWith("commit:")),
				files: window.cropFiles.length,
			}))),
			disabled: await button.isDisabled(),
		});
		const original = await snapshot();
		verify(
			"cancel before drag",
			original,
			original.disabled &&
				original.crop?.width === target.width &&
				original.crop.y === target.y &&
				original.commits.join() === `commit:${target.width}`,
		);
		const gestures = smaller
			? ["pointercancel", "Escape"]
			: ["pointercancel", "Escape", "return", "exact", "horizontal", "release"];
		for (const finish of gestures) {
			const box = await top.boundingBox();
			if (!box) throw Error("Missing drag handle");
			const x = box.x + box.width / 2;
			const y = box.y + box.height / 2;
			await top.evaluate((node) =>
				node.addEventListener(
					"pointerdown",
					(event) => {
						node.setAttribute("data-test-pointer", String((event as PointerEvent).pointerId));
					},
					{ once: true },
				),
			);
			await page.mouse.move(x, y);
			await page.mouse.down();
			if (finish === "horizontal") await page.mouse.move(x + 18, y, { steps: 4 });
			else await page.mouse.move(x, y - 18, { steps: 4 });
			await settle(page);
			const preview = await snapshot();
			verify(
				"pending drag",
				{ finish, preview },
				preview.disabled &&
					preview.files === 0 &&
					preview.commits.length === 1 &&
					!!preview.crop &&
					(finish === "horizontal"
						? preview.crop.width === target.width && preview.crop.y === target.y
						: preview.crop.height > target.height && preview.crop.y < target.y),
			);
			if (finish === "pointercancel") {
				const pointerId = Number(await top.getAttribute("data-test-pointer"));
				await top.dispatchEvent("pointercancel", { pointerId, pointerType: "mouse", isPrimary: true });
			}
			if (finish === "Escape") await page.keyboard.press("Escape");
			if (finish === "exact") await page.mouse.move(x, y, { steps: 4 });
			if (finish === "return") await page.mouse.move(x, y + 18, { steps: 4 });
			await page.mouse.up();
			await settle(page);
			const result = await snapshot();
			if (finish === "release") {
				verify(
					"committed drag",
					result,
					!result.disabled &&
						result.crop?.width === preview.crop?.width &&
						result.commits.join() === `commit:${target.width},commit:${preview.crop?.width}`,
				);
				break;
			}
			if (smaller) {
				const published = result.savedCrop;
				verify(
					"published rectangle",
					{ finish, original, result },
					result.frozen === (fixture === "cropFrozen") &&
						published?.x === saved.x &&
						published.y === saved.y &&
						published.width === saved.width &&
						published.height === saved.height &&
						JSON.stringify(published) === JSON.stringify(original.savedCrop),
				);
			}
			verify(
				"restored drag",
				{ finish, result },
				result.disabled &&
					result.commits.length === 1 &&
					result.crop?.x === target.x &&
					result.crop.y === target.y &&
					result.crop.width === target.width &&
					result.crop.height === target.height,
			);
			await button.evaluate((node) => (node as HTMLButtonElement).click());
			await settle(page);
			const files = await page.evaluate(() => window.cropFiles.length);
			verify("no cancelled drag export", { finish, files }, files === 0);
		}
		if (smaller) return;
		await button.click();
		await page.waitForFunction(() => window.cropFiles.length === 1);
		const result = await snapshot();
		verify("drag export", result, result.files === 1 && result.commits.length === 2);
	};
}
