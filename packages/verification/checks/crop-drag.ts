import type { ImageCrop } from "@devultur/react";
import { settle } from "../server";
import type { Context } from "./context";
import { roundedCases } from "./crop-handles";

const saved = { x: 100, y: 60, width: 800, height: 480, replacementWidth: 880 };
const dragCases = {
	...roundedCases,
	cropSaved: saved,
	cropFrozen: saved,
	cropStepped: { x: 16, y: 13, width: 168, height: 95, replacementWidth: 210 },
};
type DragFixture = keyof typeof dragCases;

function gesturesFor(fixture: DragFixture) {
	if (fixture === "cropStepped") return ["stepped", "release"];
	if (fixture === "cropSaved" || fixture === "cropFrozen") return ["pointercancel", "Escape", "move", "sideways"];
	return ["pointercancel", "Escape", "return", "exact", "horizontal", "release"];
}

function matchesPreview(finish: string, crop: ImageCrop | null, target: typeof saved) {
	if (!crop) return false;
	if (finish === "sideways") return crop.x < target.replacementWidth - target.width && crop.y === target.y;
	if (finish === "move") return crop.y < target.y && crop.height === target.height;
	if (finish === "horizontal") return crop.width === target.width && crop.y === target.y;
	return crop.height > target.height && crop.y < target.y;
}

export function cropDrag(fixture: DragFixture) {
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
		for (const finish of gesturesFor(fixture)) {
			const part = finish === "move" || finish === "sideways" ? page.getByRole("slider", { name: "Crop" }) : top;
			const box = await part.boundingBox();
			if (!box) throw Error("Missing drag handle");
			const x = box.x + box.width / 2;
			const y = box.y + box.height / 2;
			await part.evaluate((node) =>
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
			else if (finish === "sideways") await page.mouse.move(x - 45, y, { steps: 4 });
			else await page.mouse.move(x, y - 18, { steps: 4 });
			await settle(page);
			const preview = await snapshot();
			verify(
				"pending drag",
				{ finish, preview },
				preview.disabled &&
					preview.files === 0 &&
					preview.commits.length === 1 &&
					matchesPreview(finish, preview.crop, target),
			);
			if (finish === "pointercancel") {
				const pointerId = Number(await top.getAttribute("data-test-pointer"));
				await top.dispatchEvent("pointercancel", { pointerId, pointerType: "mouse", isPrimary: true });
			}
			if (finish === "Escape") await page.keyboard.press("Escape");
			if (finish === "sideways") {
				await page.mouse.move(x - 8, y);
				await settle(page);
				await page.mouse.move(x, y);
				await settle(page);
			}
			if (finish === "exact" || finish === "move") await page.mouse.move(x, y, { steps: 4 });
			if (finish === "move") {
				await settle(page);
				const returned = await snapshot();
				verify(
					"return preview",
					returned,
					returned.crop?.x === target.x && returned.crop.y === target.y && returned.disabled,
				);
			}
			if (finish === "stepped") {
				await page.mouse.move(x, y + 1);
				await settle(page);
				const near = await snapshot();
				verify(
					"source pixel return",
					near,
					near.disabled &&
						near.crop?.width === target.width &&
						near.crop.height === target.height &&
						near.crop.y === target.y,
				);
				await page.mouse.move(x, y);
				await settle(page);
			}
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
				finish === "move" ? "restored selection move" : finish === "sideways" ? "clamped return" : "restored drag",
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
