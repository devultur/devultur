// @vitest-environment jsdom
// The upload zone primitive: its line of uploads, each one's progress, cancel, retry and removal, and what an agent
// sees. Choosing and dropping files is ui-sdk's file input; here files come in through `add`.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createAgent } from "@ui-sdk/core/agent";
import { checkServer, mount } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DrivenXhr, flush } from "./jsdom-xhr";
import { createUploadZoneController, type UploadTarget, type UploadZoneOptions, uploadZone } from "./upload-zone";

const fileNamed = (name: string, type = "image/png") => new File(["0123456789"], name, { type });
const targetOf = (file: File): UploadTarget => ({
	url: `https://r2.example.com/put/${file.name}`,
	key: `media/${file.name}`,
	id: `id-${file.name}`,
});

const line = (id: string) =>
	`<item value="${id}"><cancel value="${id}"></cancel><retry value="${id}"></retry><remove value="${id}"></remove></item>`;
const MARKUP = `<root><list>${["upload-1", "upload-2", "upload-3"].map(line).join("")}</list></root>`;

function mountZone(options: UploadZoneOptions = {}) {
	const controller = createUploadZoneController();
	const getUploadUrl = vi.fn(async (file: File) => targetOf(file));
	const view = mount(uploadZone, { getUploadUrl, controller, ...options }, MARKUP);
	return { view, controller, getUploadUrl };
}

const statuses = (view: ReturnType<typeof mountZone>["view"]) =>
	view.state.uploads.map((upload) => `${upload.name}:${upload.status}`);

beforeEach(() => {
	DrivenXhr.sent = [];
	vi.stubGlobal("XMLHttpRequest", DrivenXhr);
});

afterEach(() => {
	vi.unstubAllGlobals();
	document.body.innerHTML = "";
});

describe("upload zone uploads", () => {
	it("asks where to put a file, PUTs it with its progress, and reports it stored", async () => {
		const onComplete = vi.fn();
		const { view, controller, getUploadUrl } = mountZone({ onComplete });
		try {
			const photo = fileNamed("photo.png");
			controller.add([photo]);
			await flush();

			expect(getUploadUrl).toHaveBeenCalledWith(photo, { signal: expect.any(AbortSignal) });
			const [put] = DrivenXhr.sent;
			expect(put?.url).toBe("https://r2.example.com/put/photo.png");
			put?.progress(0.4);
			expect(view.state.uploads[0]).toMatchObject({ status: "uploading", percent: 40 });
			expect(view.part("item", "upload-1")?.getAttribute("aria-busy")).toBe("true");
			expect(view.root.hasAttribute("data-uploading")).toBe(true);

			put?.finish(200);
			await flush();
			expect(view.state.uploads[0]).toMatchObject({ status: "done", percent: 100, key: "media/photo.png" });
			expect(view.part("item", "upload-1")?.getAttribute("data-status")).toBe("done");
			expect(view.root.hasAttribute("data-uploading")).toBe(false);
			expect(onComplete).toHaveBeenCalledWith({ id: "upload-1", file: photo, target: targetOf(photo) });
			expect(view.announced).toContain("photo.png uploaded.");
		} finally {
			view.unmount();
		}
	});

	it("uploads a few at a time, and starts the next one in line as one ends", async () => {
		const { view, controller } = mountZone({ multiple: true, concurrency: 2 });
		try {
			controller.add(["a.png", "b.png", "c.png"].map((name) => fileNamed(name)));
			await flush();
			expect(statuses(view)).toEqual(["a.png:uploading", "b.png:uploading", "c.png:queued"]);
			expect(DrivenXhr.sent).toHaveLength(2);

			DrivenXhr.sent[0]?.finish(200);
			await flush();
			expect(statuses(view)).toEqual(["a.png:done", "b.png:uploading", "c.png:uploading"]);
			expect(DrivenXhr.sent).toHaveLength(3);
		} finally {
			view.unmount();
		}
	});

	it("marks a file failed when its URL or its PUT fails, says why, and moves the line on", async () => {
		const onError = vi.fn();
		const getUploadUrl = vi.fn(async (file: File) => {
			if (file.name === "a.png") throw new Error("Quota exceeded");
			return targetOf(file);
		});
		const { view, controller } = mountZone({ multiple: true, concurrency: 1, getUploadUrl, onError });
		try {
			controller.add([fileNamed("a.png"), fileNamed("b.png")]);
			await flush();
			expect(view.state.uploads[0]).toMatchObject({ status: "failed", error: "Quota exceeded" });
			expect(onError).toHaveBeenCalledWith({ id: "upload-1", file: expect.any(File), error: expect.any(Error) });

			DrivenXhr.sent[0]?.finish(500);
			await flush();
			expect(view.state.uploads[1]).toMatchObject({ status: "failed", error: "Upload failed with status 500" });
			expect(view.announced).toContain("b.png failed to upload.");
		} finally {
			view.unmount();
		}
	});

	it("replaces the file in the zone with a new one, without multiple, canceling its upload", async () => {
		const { view, controller } = mountZone();
		try {
			controller.add([fileNamed("old.png")]);
			await flush();
			controller.add([fileNamed("new.png"), fileNamed("extra.png")]);
			await flush();

			expect(DrivenXhr.sent[0]?.isAborted).toBe(true);
			expect(statuses(view)).toEqual(["new.png:uploading"]);
		} finally {
			view.unmount();
		}
	});

	it("aborts what's uploading when the zone goes", async () => {
		const { view, controller } = mountZone();
		controller.add([fileNamed("photo.png")]);
		await flush();
		view.unmount();

		expect(DrivenXhr.sent[0]?.isAborted).toBe(true);
	});
});

describe("upload zone cancel, retry and remove", () => {
	it("cancels an upload, keeps it listed, and retries it with a new URL", async () => {
		const onError = vi.fn();
		const { view, controller, getUploadUrl } = mountZone({ onError });
		try {
			controller.add([fileNamed("photo.png")]);
			await flush();
			await view.click(view.part("cancel", "upload-1") as HTMLElement);

			expect(DrivenXhr.sent[0]?.isAborted).toBe(true);
			expect(view.state.uploads[0]).toMatchObject({ status: "canceled", percent: 0 });
			expect(onError).not.toHaveBeenCalled();

			await view.click(view.part("retry", "upload-1") as HTMLElement);
			await flush();
			expect(getUploadUrl).toHaveBeenCalledTimes(2);
			expect(DrivenXhr.sent).toHaveLength(2);
			expect(view.state.uploads[0]?.status).toBe("uploading");
		} finally {
			view.unmount();
		}
	});

	it("doesn't PUT a file canceled while its URL was on the way", async () => {
		let resolveUrl: (target: UploadTarget) => void = () => {};
		let urlSignal: AbortSignal | undefined;
		const getUploadUrl = (_file: File, { signal }: { signal: AbortSignal }) => {
			urlSignal = signal;
			return new Promise<UploadTarget>((resolve) => {
				resolveUrl = resolve;
			});
		};
		const { view, controller } = mountZone({ getUploadUrl });
		try {
			controller.add([fileNamed("photo.png")]);
			await flush();
			controller.cancel("upload-1");
			resolveUrl(targetOf(fileNamed("photo.png")));
			await flush();

			expect(urlSignal?.aborted).toBe(true);
			expect(DrivenXhr.sent).toHaveLength(0);
			expect(view.state.uploads[0]?.status).toBe("canceled");
		} finally {
			view.unmount();
		}
	});

	it("removes a file from the list, canceling its upload", async () => {
		const { view, controller } = mountZone({ multiple: true });
		try {
			controller.add([fileNamed("a.png"), fileNamed("b.png")]);
			await flush();
			await view.click(view.part("remove", "upload-1") as HTMLElement);

			expect(DrivenXhr.sent[0]?.isAborted).toBe(true);
			expect(statuses(view)).toEqual(["b.png:uploading"]);
		} finally {
			view.unmount();
		}
	});

	it("names each button for its file, and shows cancel or retry as the upload allows", async () => {
		const { view, controller } = mountZone();
		try {
			controller.add([fileNamed("photo.png")]);
			await flush();
			expect(view.part("cancel", "upload-1")?.getAttribute("aria-label")).toBe("Cancel uploading photo.png");
			expect(view.part("remove", "upload-1")?.getAttribute("aria-label")).toBe("Remove photo.png");
			expect(view.part("retry", "upload-1")?.isConnected).toBe(false);

			DrivenXhr.sent[0]?.finish(500);
			await flush();
			expect(view.part("cancel", "upload-1")?.isConnected).toBe(false);
			expect(view.part("retry", "upload-1")?.getAttribute("aria-label")).toBe("Retry uploading photo.png");
		} finally {
			view.unmount();
		}
	});

	it("refuses an upload that isn't there, or one in the wrong state, saying what is", async () => {
		const { view, controller } = mountZone();
		try {
			expect(() => controller.cancel("upload-9")).toThrow('No upload "upload-9". Uploads: none.');
			controller.add([fileNamed("photo.png")]);
			await flush();
			expect(() => controller.retry("upload-1")).toThrow(
				'Upload "upload-1" (photo.png) is uploading: only a failed or canceled one can be retried.',
			);
			DrivenXhr.sent[0]?.finish(200);
			await flush();
			expect(() => controller.cancel("upload-1")).toThrow("is done: only a waiting or uploading one can be canceled.");
		} finally {
			view.unmount();
		}
	});

	it("takes no files while disabled, and disables its buttons", async () => {
		const { view, controller } = mountZone({ disabled: true });
		try {
			controller.add([fileNamed("photo.png")]);
			expect(view.state.uploads).toEqual([]);
			expect(view.root.hasAttribute("data-disabled")).toBe(true);
		} finally {
			view.unmount();
		}
	});
});

describe("upload zone rendering", () => {
	it("renders on the server without reading browser globals", () => {
		const html = checkServer(uploadZone, {}, "<root><list></list></root>");
		expect(html).toContain('data-slot="upload-zone"');
	});

	it("is styled only through parts it has, or the ui-sdk parts it holds", () => {
		const css = readFileSync(join(import.meta.dirname, "../styles.css"), "utf8");
		const styled = new Set([...css.matchAll(/data-slot="(upload-zone[a-z-]*)"/g)].map(([, slot]) => slot));
		const parts = Object.keys(uploadZone.slots).map((slot) =>
			slot === "root" ? "upload-zone" : `upload-zone-${slot}`,
		);

		expect(styled.size).toBeGreaterThan(2);
		for (const slot of styled) expect(parts, `styles.css styles ${slot}`).toContain(slot);
	});
});

describe("upload zone with an agent", () => {
	it("shows an agent each file with its status and progress, and cancels when asked", async () => {
		const agent = createAgent();
		const { view, controller } = mountZone();
		try {
			controller.add([fileNamed("photo.png")]);
			await flush();
			DrivenXhr.sent[0]?.progress(0.5);

			const [zone] = agent.snapshot().filter((component) => component.component === "upload-zone");
			expect(zone).toMatchObject({
				actions: ["cancel", "retry", "remove"],
				uploads: [{ id: "upload-1", name: "photo.png", status: "uploading", percent: 50 }],
			});

			const result = await agent.act({ steps: [{ ref: zone?.ref ?? "", action: "cancel", args: ["upload-1"] }] });
			expect(result).toMatchObject({ ok: true });
			expect(DrivenXhr.sent[0]?.isAborted).toBe(true);
		} finally {
			view.unmount();
		}
	});
});
