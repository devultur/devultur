import { createHash } from "node:crypto";
import { settle } from "../server";
import type { Context } from "./context";

export async function uploads({ page, open, verify }: Context) {
	const sent: { path: string; digest: string }[] = [];
	page.on("response", (response) => {
		const { pathname } = new URL(response.url());
		if (response.request().method() === "PUT" && pathname.startsWith("/test-upload/"))
			sent.push({ path: pathname, digest: response.headers()["x-upload-digest"] });
	});
	await open("uploads");
	const input = page.locator('input[type="file"]');
	const files = [
		{ name: "icon.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg/>") },
		{ name: "photo.JPG", mimeType: "application/octet-stream", buffer: Buffer.from("photo") },
		{ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("notes") },
	];
	await input.setInputFiles(files);
	await settle(page);
	const rejected = await page.locator('[data-name="rejected"]').textContent();
	const names = await page.locator('[data-name="upload-zone-name"]').allTextContents();
	verify("file rules", { names, rejected }, rejected === "notes.txt" && names.join(",") === "icon.svg,photo.JPG");
	await page.locator('[data-slot="upload-zone-item"][data-status="done"]').nth(1).waitFor();
	await settle(page);
	const expected = files.slice(0, 2).map((file) => ({
		path: `/test-upload/${file.name}`,
		digest: createHash("sha256").update(file.buffer).digest("hex"),
	}));
	verify(
		"upload bytes",
		{ sent, expected },
		sent.length === expected.length &&
			expected.every((file) => sent.some((put) => put.path === file.path && put.digest === file.digest)),
	);
	const completed = await page.locator('[data-name="completed"]').textContent();
	verify("stored files", { completed }, completed === "icon.svg=stored/icon.svg,photo.JPG=stored/photo.JPG");
}
