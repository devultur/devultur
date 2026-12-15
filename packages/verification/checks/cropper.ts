import { join } from "node:path";
import { settle } from "../server";
import { directory } from "../workspace";
import type { Context } from "./context";

const selection = '[data-slot="image-cropper-selection"]';
const handles = '[data-slot="image-cropper-handle"]';
const zoom = '[data-slot="image-cropper-zoom"]';
const confirm = '[data-slot="image-cropper-confirm"]';

async function bakedFile({ page, verify }: Context, mode: "box" | "frame" | "initial") {
	const isCircle = mode === "frame";
	await page.waitForFunction(() => window.cropEvents.length > 0);
	const result = await page.evaluate(async () => {
		const file = window.cropFiles[0];
		if (!file) return { events: window.cropEvents };
		const image = new Image();
		image.src = URL.createObjectURL(file);
		try {
			await image.decode();
			const canvas = document.createElement("canvas");
			canvas.width = image.naturalWidth;
			canvas.height = image.naturalHeight;
			const context = canvas.getContext("2d")!;
			context.drawImage(image, 0, 0);
			return {
				events: window.cropEvents,
				name: file.name,
				type: file.type,
				width: canvas.width,
				height: canvas.height,
				center: [...context.getImageData(48, 48, 1, 1).data],
				zoomSample: [...context.getImageData(54, 48, 1, 1).data],
				corner: [...context.getImageData(0, 0, 1, 1).data],
				right: [...context.getImageData(82, 48, 1, 1).data],
			};
		} finally {
			URL.revokeObjectURL(image.src);
		}
	});
	verify(
		"baked file",
		result,
		result.events.join() === "crop" &&
			result.name === "sample.png" &&
			result.type === "image/png" &&
			result.width === 96 &&
			result.height === 96,
	);
	verify(
		"baked pixels",
		result,
		result.corner?.[3] === (isCircle ? 0 : 255) &&
			result.center?.join() === (mode === "box" ? "0,0,255,255" : "255,0,0,255") &&
			result.right?.join() === (mode === "initial" ? "255,0,0,255" : "0,0,255,255"),
	);
	if (isCircle) verify("exported zoom", result, result.zoomSample?.join() === "255,0,0,255");
}

async function cropBox(context: Context) {
	const { open, page, verify } = context;
	await open("cropBox");
	const names = await page
		.locator(handles)
		.evaluateAll((items) => items.map((item) => item.getAttribute("aria-label")));
	const sliders = await page.locator(zoom).count();
	verify(
		"box controls",
		{ names, sliders },
		sliders === 0 &&
			names.join() ===
				"Top left corner,Top edge,Top right corner,Right edge,Bottom right corner,Bottom edge,Bottom left corner,Left edge",
	);
	const area = page.locator(selection);
	await area.press("Shift+ArrowRight");
	await area.press("Shift+ArrowRight");
	await settle(page);
	const crop = await page.evaluate(() => window.cropper.getCrop());
	const label = await area.getAttribute("aria-valuetext");
	verify(
		"box motion",
		{ crop, label },
		crop?.x === 100 &&
			crop.y === 30 &&
			crop.width === 240 &&
			crop.height === 240 &&
			label === "240 by 240 pixels, at 100, 30",
	);
	const button = page.locator(confirm);
	await button.click();
	await bakedFile(context, "box");
	const busy = await button.getAttribute("aria-busy");
	const text = await button.textContent();
	await button.evaluate((button) => (button as HTMLButtonElement).click());
	await settle(page);
	const calls = await page.evaluate(() => window.cropFiles.length);
	verify("pending crop", { busy, text, calls }, busy === "true" && text === "Processing…" && calls === 1);
	await page.evaluate(() => window.finishCrop?.());
	await settle(page);
	const ready = await button.textContent();
	verify(
		"crop settled",
		{ ready },
		ready === "Crop image" && (await button.isEnabled()) && !(await button.getAttribute("aria-busy")),
	);
}

async function cropFrame(context: Context) {
	const { open, page, verify } = context;
	await open("cropFrame");
	const slider = page.locator(zoom);
	const count = await page.locator(handles).count();
	const name = await slider.getAttribute("aria-label");
	const before = await page.evaluate(() => window.cropper.getCrop());
	verify("frame controls", { count, name, before }, count === 0 && name === "Zoom" && before?.width === 300);
	await slider.press("End");
	await settle(page);
	const crop = await page.evaluate(() => window.cropper.getCrop());
	const value = await slider.inputValue();
	verify(
		"frame zoom",
		{ crop, value },
		value === "3" && crop?.width === 100 && crop.height === 100 && crop.x === 150 && crop.y === 100,
	);
	await page.locator(confirm).click();
	await bakedFile(context, "frame");
}

async function cropReject({ page, open, verify }: Context) {
	await open("cropReject");
	const cors = await page.locator("img").getAttribute("crossorigin");
	verify("url access", { cors }, cors === "anonymous");
	await page.locator(confirm).click();
	await settle(page);
	const events = await page.evaluate(() => window.cropEvents);
	verify("undersized source", { events }, events.join() === "too_small");
}

async function cropTurn({ page, open, verify }: Context) {
	await open("cropTurn");
	await page.locator(selection).press("r");
	await settle(page);
	const crop = await page.evaluate(() => window.cropper.getCrop());
	verify(
		"rotated selection",
		crop,
		crop?.rotation === 90 &&
			crop.width === 300 &&
			crop.height === 169 &&
			crop.x === 0 &&
			crop.y >= 0 &&
			crop.y + crop.height <= 400,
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
	await settle(page);
	const events = await page.evaluate(() => window.cropEvents);
	verify("turned minimum", { events }, events.join() === "too_small");
}

async function cropControlled({ page, open, verify }: Context) {
	await open("cropControlled");
	await page.locator(confirm).click();
	await settle(page);
	const events = await page.evaluate(() => window.cropEvents);
	verify("outside image", { events }, events.join() === "too_small");
}

async function cropUpload({ page, open, verify }: Context) {
	await open("cropUpload");
	async function pickPhoto() {
		const chooser = page.waitForEvent("filechooser");
		await page.getByRole("button", { name: "Pick photo" }).click();
		await (await chooser).setFiles(join(directory, "app/public/sprite.png"));
		await page.locator(`${confirm}:enabled`).waitFor();
	}
	await pickPhoto();
	const range = await page.locator(zoom).getAttribute("max");
	const label = await page.locator(selection).getAttribute("aria-valuetext");
	verify("upload frame", { range, label }, range === "3" && label === "90 por 90 píxeles, en 35, 0");
	await page.getByRole("button", { name: "Cancelar" }).click();
	await settle(page);
	const cancelled = {
		images: await page.locator("img").count(),
		files: await page.evaluate(() => window.cropFiles.length),
	};
	verify("cancel crop", cancelled, cancelled.images === 0 && cancelled.files === 0);
	await pickPhoto();
	await page.getByRole("button", { name: "Recortar y subir" }).waitFor();
	await page.getByRole("button", { name: "English" }).click();
	await settle(page);
	const english = await page.locator(selection).getAttribute("aria-valuetext");
	verify("upload description", { english }, english === "90 by 90 pixels, at 35, 0");
	await page.getByRole("button", { name: "Crop and upload" }).click();
	await page.waitForFunction(() => window.cropFiles.length > 0);
	await settle(page);
	const uploaded = await page.evaluate(async () => {
		const [file] = window.cropFiles;
		const image = new Image();
		image.src = URL.createObjectURL(file);
		try {
			await image.decode();
			return {
				count: window.cropFiles.length,
				name: file.name,
				type: file.type,
				width: image.naturalWidth,
				height: image.naturalHeight,
				open: !!document.querySelector("img"),
			};
		} finally {
			URL.revokeObjectURL(image.src);
		}
	});
	verify(
		"uploaded crop",
		uploaded,
		uploaded.count === 1 &&
			uploaded.name === "sprite.png" &&
			uploaded.type === "image/png" &&
			uploaded.width === 36 &&
			uploaded.height === 36 &&
			!uploaded.open,
	);
	const errors = await page.evaluate(() => window.cropEvents);
	verify("completion rejection", { errors }, errors.join() === "Could not save reference");
}

async function cropInitial(context: Context) {
	const { open, page, verify } = context;
	await open("cropInitial");
	const crop = await page.evaluate(() => window.cropper.getCrop());
	verify("initial file crop", crop, crop?.x === 12 && crop.y === 20 && crop.width === 160 && crop.height === 160);
	const spanish = await page.locator(selection).getAttribute("aria-valuetext");
	await page.getByRole("button", { name: "English" }).click();
	await settle(page);
	const english = await page.locator(selection).getAttribute("aria-valuetext");
	const descriptions = await page
		.locator(handles)
		.evaluateAll((items) => items.map((item) => item.getAttribute("aria-valuetext")));
	verify(
		"crop descriptions",
		{ spanish, english, descriptions },
		spanish === "160 por 160 píxeles, en 12, 20" &&
			english === "160 by 160 pixels, at 12, 20" &&
			descriptions.length === 8 &&
			descriptions.every((description) => description === "160 by 160 pixels"),
	);
	await page.locator(confirm).click();
	await bakedFile(context, "initial");
}

async function cropCancelled({ open, page, verify }: Context) {
	await open("cropCancelled");
	const button = page.locator(confirm);
	const initial = await button.isDisabled();
	verify("cancel initial", { initial }, initial);
	await page.getByRole("button", { name: "Next photo" }).click();
	await page.waitForFunction(() => window.cropEvents.length >= 2);
	await settle(page);
	const enabled = await button.isEnabled();
	verify("accept replacement", { enabled }, enabled);
	await page.getByRole("button", { name: "Next photo" }).click();
	await page.waitForFunction(() => window.cropEvents.length >= 3);
	await settle(page);
	const disabled = await button.isDisabled();
	const events = await page.evaluate(() => window.cropEvents);
	verify("cancel replacement", { disabled, events }, disabled && events.join() === "cancelled,accepted,cancelled");
}

export const cropperChecks = {
	cropInitial: { run: cropInitial },
	cropCancelled: { run: cropCancelled },
	cropTurn: { run: cropTurn },
	cropControlled: { run: cropControlled },
	cropUpload: { run: cropUpload },
	cropBox: { run: cropBox },
	cropFrame: { run: cropFrame },
	cropReject: { run: cropReject },
};
