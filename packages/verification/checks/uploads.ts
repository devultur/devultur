import { settle } from "../server";
import type { Context } from "./context";

export async function uploads({ page, open, verify }: Context) {
	const sent: string[] = [];
	page.on("request", (request) => {
		const { pathname } = new URL(request.url());
		if (request.method() === "PUT" && pathname.startsWith("/test-upload/")) sent.push(pathname);
	});
	await open("uploads");
	const input = page.locator('input[type="file"]');
	await input.setInputFiles([
		{ name: "icon.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg/>") },
		{ name: "photo.JPG", mimeType: "application/octet-stream", buffer: Buffer.from("photo") },
		{ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("notes") },
	]);
	await settle(page);
	const rejected = await page.locator('[data-name="rejected"]').textContent();
	const names = await page.locator('[data-name="upload-zone-name"]').allTextContents();
	verify("file rules", { names, rejected }, rejected === "notes.txt" && names.join(",") === "icon.svg,photo.JPG");
	await page.locator('[data-slot="upload-zone-item"][data-status="done"]').nth(1).waitFor();
	await settle(page);
	const completed = await page.locator('[data-name="completed"]').textContent();
	verify(
		"stored files",
		{ sent, completed },
		[...sent].sort().join(",") === "/test-upload/icon.svg,/test-upload/photo.JPG" && completed === "icon.svg,photo.JPG",
	);
}
