import { settle } from "../server";
import type { Context } from "./context";
import { nativeScale } from "./crop-boundary";

export async function snapshot(page: Context["page"]) {
	return page.evaluate(() => ({
		crop: window.cropper.getCrop(),
		published: window.savedCrop,
		frozen: Object.isFrozen(window.savedCrop),
		events: window.cropEvents,
	}));
}

async function press(page: Context["page"], name = "Crop") {
	const selection = page.getByRole("slider", { name });
	const box = await selection.boundingBox();
	if (!box) throw Error("Missing selection");
	const x = box.x + box.width / 2;
	const y = box.y + box.height / 2;
	await page.mouse.move(x, y);
	await page.mouse.down();
	await settle(page);
	return { x, y };
}

function unmountCrop(fixture: "cropUnmount" | "cropFrozenUnmount") {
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

async function cropOwnerPress({ page, open, verify }: Context) {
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

type RenderFixture =
	| "cropHandleAncestorParallel"
	| "cropSdkAncestorPress"
	| "cropRootRender"
	| "cropRenderPress"
	| "cropSdkPress"
	| "cropSdkRenderPress"
	| "cropOwnerPress";

function renderedSelection(fixture: RenderFixture) {
	return async ({ page, open, verify }: Context) => {
		const edited = fixture !== "cropRootRender";
		const pressed = edited ? 120 : 100;
		const parallel = fixture === "cropHandleAncestorParallel";
		const origin = parallel || fixture === "cropSdkAncestorPress" ? 100 : pressed;
		const commits = edited ? "commit:100,commit:120" : "commit:100";
		for (const finish of edited ? ["return", "keyed return", "Escape"] : ["Escape"]) {
			await open(fixture, 1100);
			await nativeScale(page, 1000);
			const { x, y } = await press(page, parallel ? "Top edge" : "Crop");
			const initial = await snapshot(page);
			verify(
				"pressed position",
				initial,
				initial.frozen &&
					initial.crop?.x === pressed &&
					initial.published?.x === origin &&
					initial.events.join() === commits,
			);
			if (finish !== "return") {
				await page.getByRole("slider", { name: "Crop" }).press("ArrowRight");
				await settle(page);
				const keyed = await snapshot(page);
				verify("keyed position", keyed, keyed.crop?.x === pressed + 1);
			}
			await page.mouse.move(x - 45, y, { steps: 4 });
			await settle(page);
			const preview = await snapshot(page);
			verify("rendered preview", preview, preview.crop?.x === (parallel ? origin : origin - 45));
			if (finish !== "Escape") await page.mouse.move(x, y, { steps: 4 });
			else await page.keyboard.press("Escape");
			await page.mouse.up();
			await settle(page);
			const restored = await snapshot(page);
			const expected = finish === "return" ? commits : `${commits},commit:${pressed + 1}`;
			verify(
				"rendered rollback",
				{ finish, restored },
				restored.crop?.x === origin && restored.published?.x === origin && restored.events.join() === expected,
			);
			await checkExport({ page, verify }, origin);
		}
	};
}

async function resizeAfterKey({ page, open, verify }: Context) {
	for (const grouped of [false, true]) {
		await open("cropHandleAncestorParallel", 1100);
		await nativeScale(page, 1000);
		const top = page.getByRole("slider", { name: "Top edge" });
		const pointer = {
			pointerId: 1,
			pointerType: "mouse",
			isPrimary: true,
			button: 0,
			buttons: 1,
			clientX: 500,
			clientY: 100,
		};
		await top.dispatchEvent("pointerdown", pointer);
		await top.press("ArrowUp");
		await settle(page);
		const keyed = await snapshot(page);
		verify("resized by key", keyed, keyed.crop?.x === 120 && keyed.crop.y === 59 && keyed.crop.height === 481);
		// The same task delivers both moves before the SDK's animation frame.
		await top.evaluate(
			async (node, { pointer, grouped }) => {
				const start = { ...pointer, bubbles: true, clientX: 470 };
				const end = { ...start, clientX: 455, clientY: 99 };
				node.dispatchEvent(new PointerEvent("pointermove", start));
				if (!grouped) await new Promise(requestAnimationFrame);
				node.dispatchEvent(new PointerEvent("pointermove", end));
				node.dispatchEvent(new PointerEvent("pointerup", { ...end, buttons: 0 }));
			},
			{ pointer, grouped },
		);
		await settle(page);
		const result = await snapshot(page);
		verify(
			grouped ? "coalesced resize" : "separate resize",
			result,
			result.crop?.x === 100 &&
				result.crop.y === 59 &&
				result.crop.width === 800 &&
				result.crop.height === 481 &&
				result.events.join() === "commit:100,commit:120,commit:120,commit:100",
		);
		await checkExport({ page, verify }, 100, 481);
	}
}

async function smallerOrigin({ page, open, verify }: Context) {
	for (const finish of ["parallel", "key", "return", "Escape"]) {
		await open("cropSmallerOrigin", 1100);
		await page.getByRole("button", { name: "Replace photo" }).click();
		await page.waitForFunction(() => document.querySelector("img")?.naturalWidth === 880);
		await nativeScale(page, 880);
		const { x, y } = await press(page, "Top edge");
		if (finish === "key") await page.getByRole("slider", { name: "Crop" }).press("ArrowRight");
		await settle(page);
		const accepted = await snapshot(page);
		const expectedX = finish === "key" ? 41 : 40;
		verify(
			"accepted alternative",
			accepted,
			accepted.crop?.x === expectedX && accepted.crop.width === 800 && accepted.published?.x === 100 && accepted.frozen,
		);
		if (finish === "parallel" || finish === "key") await page.mouse.move(x - 45, y, { steps: 3 });
		else {
			await page.mouse.move(x, y - 18, { steps: 3 });
			await settle(page);
			const preview = await snapshot(page);
			verify("smaller preview", preview, preview.crop?.width !== accepted.crop?.width);
			if (finish === "return") await page.mouse.move(x, y);
			else await page.keyboard.press("Escape");
		}
		await page.mouse.up();
		await settle(page);
		const restored = await snapshot(page);
		verify(
			"smaller origin",
			{ finish, accepted, restored },
			JSON.stringify(restored.crop) === JSON.stringify(accepted.crop) &&
				restored.published?.x === 100 &&
				restored.events.join() === accepted.events.join(),
		);
		await checkExport({ page, verify }, expectedX);
	}
}

export async function checkExport(
	{ page, verify }: Pick<Context, "page" | "verify">,
	origin: number,
	height = 480,
	width = 800,
) {
	await page.getByRole("button", { name: "Confirm" }).click();
	await page.waitForFunction(() => window.cropFiles.length > 0);
	const result = await page.evaluate(async (edge) => {
		const image = await createImageBitmap(window.cropFiles[0]);
		try {
			const context = document.createElement("canvas").getContext("2d")!;
			context.drawImage(image, 0, 0);
			return {
				width: image.width,
				height: image.height,
				files: window.cropFiles.length,
				edge: [...context.getImageData(edge, 12, 2, 1).data],
				topLeft: [...context.getImageData(0, 0, 1, 1).data],
			};
		} finally {
			image.close();
		}
	}, 209 - origin);
	verify(
		"rendered export",
		result,
		result.files === 1 &&
			result.width === width &&
			result.height === height &&
			result.edge.join() === "255,0,0,255,0,0,255,255",
	);
	return result;
}

export const gestureChecks = {
	cropRootRender: { run: renderedSelection("cropRootRender") },
	cropRenderPress: { run: renderedSelection("cropRenderPress") },
	cropSdkPress: { run: renderedSelection("cropSdkPress") },
	cropSmallerOrigin: { run: smallerOrigin },
	cropResizeAfterKey: { run: resizeAfterKey },
	cropHandleAncestorParallel: { run: renderedSelection("cropHandleAncestorParallel") },
	cropSdkAncestorPress: { run: renderedSelection("cropSdkAncestorPress") },
	cropSdkRenderPress: { run: renderedSelection("cropSdkRenderPress") },
	cropChildPress: { run: renderedSelection("cropOwnerPress") },
	cropOwnerPress: { run: cropOwnerPress },
	cropUnmount: { run: unmountCrop("cropUnmount") },
	cropFrozenUnmount: { run: unmountCrop("cropFrozenUnmount") },
};
