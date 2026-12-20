import { settle } from "../server";
import type { Context } from "./context";

type Fixture = "cropSaved" | "cropFrozen";

async function replaceAtNativeScale(page: Context["page"]) {
	await page.getByRole("button", { name: "Replace photo" }).click();
	await page.waitForFunction(() => document.querySelector("img")?.naturalWidth === 880);
	await nativeScale(page, 880);
}

export async function nativeScale(page: Context["page"], width: number) {
	await page.locator('[data-slot="image-cropper-viewport"]').evaluate((node, width) => {
		const viewport = node as HTMLElement;
		const style = getComputedStyle(viewport);
		viewport.style.maxHeight = "none";
		viewport.style.width = `${width + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)}px`;
		viewport.style.height = `${600 + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)}px`;
	}, width);
	await settle(page);
}

async function snapshot(page: Context["page"]) {
	return page.evaluate(() => ({
		crop: window.cropper.getCrop(),
		saved: window.savedCrop,
		frozen: Object.isFrozen(window.savedCrop),
		commits: window.cropEvents.filter((event) => event.startsWith("commit:")),
		files: window.cropFiles.length,
		disabled: document.querySelector<HTMLButtonElement>('[data-slot="image-cropper-confirm"]')?.disabled,
	}));
}

export function boundaryRelease(fixture: Fixture | "cropRejectOrigin") {
	return async ({ page, open, verify }: Context) => {
		await open(fixture, 1100);
		await replaceAtNativeScale(page);
		const imageWidth = await page.locator("img").evaluate((node) => node.getBoundingClientRect().width);
		verify("native scale", { imageWidth }, imageWidth === 880);
		const selection = page.getByRole("slider", { name: "Crop" });
		const rejectOrigin = fixture === "cropRejectOrigin";
		for (const finish of rejectOrigin ? ["return"] : ["return", "edge"]) {
			const box = await selection.boundingBox();
			if (!box) throw Error("Missing selection");
			const x = Math.round(box.x + box.width / 2);
			const y = Math.round(box.y + box.height / 2);
			await page.mouse.move(x, y);
			await page.mouse.down();
			const offsets = finish === "return" ? [-45, -20, -8, 0] : fixture === "cropFrozen" ? [-45, -20] : [-20];
			for (const offset of offsets) {
				await page.mouse.move(x + offset, y);
				await settle(page);
				const preview = await snapshot(page);
				verify(
					"boundary preview",
					{ finish, offset, preview },
					preview.crop?.x === Math.min(80, 100 + offset) && preview.disabled === true && preview.commits.length === 1,
				);
			}
			await page.mouse.up();
			await settle(page);
			const result = await snapshot(page);
			if (rejectOrigin) {
				const decisions = await page.evaluate(() =>
					window.cropEvents.filter((event) => event.startsWith("rejected-origin:") || event.startsWith("accepted-x:")),
				);
				verify(
					"rejected restoration",
					{ result, decisions },
					decisions.join() === "rejected-origin:100,accepted-x:80" &&
						result.crop?.x === 80 &&
						result.disabled === false &&
						result.commits.length === 2 &&
						result.files === 0,
				);
				continue;
			}
			if (finish === "return") {
				verify(
					"boundary return",
					result,
					result.crop?.x === 100 && result.disabled === true && result.commits.length === 1 && !result.files,
				);
				continue;
			}
			verify(
				"boundary release",
				result,
				result.crop?.x === 80 &&
					result.saved?.x === 100 &&
					result.disabled === false &&
					result.commits.join() === "commit:800,commit:800",
			);
		}
		await page.locator('[data-slot="image-cropper-confirm"]').click();
		await page.waitForFunction(() => window.cropFiles.length === 1);
		const file = await page.evaluate(async () => {
			const image = await createImageBitmap(window.cropFiles[0]);
			try {
				return [image.width, image.height];
			} finally {
				image.close();
			}
		});
		verify("boundary export", { file }, file.join() === "800,480");
	};
}

export function keyBeforeDrag(fixture: Fixture | "cropSdkHandle" | "cropSdkSelection") {
	return async ({ page, open, verify }: Context) => {
		await open(fixture, 1100);
		const selection = fixture === "cropSdkSelection";
		const frozen = fixture === "cropFrozen" || selection;
		if (!frozen) await replaceAtNativeScale(page);
		const initial = await snapshot(page);
		const edge = page.getByRole("slider", { name: selection ? "Crop" : "Top edge" });
		const box = await edge.boundingBox();
		if (!box) throw Error("Missing pointer target");
		const x = box.x + box.width / 2;
		const y = box.y + box.height / 2;
		await page.mouse.move(x, y);
		await page.mouse.down();
		await edge.press("ArrowUp");
		await settle(page);
		const keyed = await snapshot(page);
		verify(
			"key before drag",
			keyed,
			(selection ? keyed.crop?.y === 59 : keyed.crop?.height === 481) && keyed.commits.length === 2,
		);
		await page.mouse.move(x, y - 18, { steps: 3 });
		await settle(page);
		const preview = await snapshot(page);
		verify("drag after key", preview, !!preview.crop && (selection ? preview.crop.y < 59 : preview.crop.height > 481));
		await page.keyboard.press("Escape");
		await page.mouse.up();
		await settle(page);
		const result = await snapshot(page);
		verify(
			"pressed crop rollback",
			{ initial, result },
			result.saved?.x === 100 &&
				result.frozen === frozen &&
				JSON.stringify(result.crop) === JSON.stringify(frozen ? initial.crop : keyed.crop) &&
				!!result.crop &&
				result.crop.x + result.crop.width <= (frozen ? 1000 : 880) &&
				JSON.stringify(result.saved) === JSON.stringify(initial.saved) &&
				result.commits.length === 2,
		);
	};
}
