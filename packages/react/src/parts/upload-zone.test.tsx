// @vitest-environment jsdom
// The upload zone parts: files chosen in ui-sdk's file input upload with their progress, and each line's buttons.

import type { MediaRouter } from "@devultur/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { Field } from "@ui-sdk/react/field";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "../agent";
import {
	createUploadZoneController,
	UploadZone,
	UploadZoneItem,
	UploadZoneList,
	UploadZoneTrigger,
} from "./upload-zone";

// A PUT the test drives: it waits until the test reports its progress and finishes it.
class DrivenXhr extends EventTarget {
	static sent: DrivenXhr[] = [];
	readonly upload = new EventTarget();
	status = 0;
	responseText = "";
	body: Blob | null = null;
	isAborted = false;
	open() {}
	setRequestHeader() {}
	send(body: Blob) {
		this.body = body;
		DrivenXhr.sent.push(this);
	}
	abort() {
		this.isAborted = true;
		this.dispatchEvent(new Event("abort"));
	}
	progress(fraction: number) {
		const total = this.body?.size ?? 0;
		this.upload.dispatchEvent(
			new ProgressEvent("progress", { lengthComputable: true, loaded: total * fraction, total }),
		);
	}
	finish(status = 200) {
		this.status = status;
		this.responseText = "{}";
		this.dispatchEvent(new Event("load"));
	}
}

const fileNamed = (name: string, type = "image/png") => new File(["0123456789"], name, { type });
const getUploadUrl = async (file: File) => ({
	url: `https://r2.example.com/put/${file.name}`,
	key: `media/${file.name}`,
});

async function choose(...files: File[]) {
	const input = document.querySelector<HTMLInputElement>("input[type='file']");
	if (!input) throw new Error("No file input");
	fireEvent.change(input, { target: { files } });
	await act(settle);
}

// What screen readers hear: ui-sdk's live regions, as they're written.
function recordAnnouncements() {
	for (const region of document.querySelectorAll("[data-ui-sdk-announcer]")) region.textContent = "";
	const heard: string[] = [];
	const observer = new MutationObserver((records) => {
		for (const { target } of records) {
			const region = target instanceof Element ? target.closest("[data-ui-sdk-announcer]") : null;
			if (region?.textContent) heard.push(region.textContent);
		}
	});
	observer.observe(document.body, { childList: true, subtree: true, characterData: true });
	return {
		heard,
		removals: () => heard.filter((text) => text.includes("removed")),
		stop: () => observer.disconnect(),
	};
}
// The zone tells what ended together after 250 ms, and ui-sdk writes a message 100 ms after it's asked: past both, no
// second message comes.
const heardAll = () => act(() => new Promise((resolve) => setTimeout(resolve, 450)));
const heardSoon = (messages: () => string[], expected: string[]) =>
	act(() => vi.waitFor(() => expect(messages()).toEqual(expected), { timeout: 2000 }));

const lineTexts = () =>
	[...document.querySelectorAll("[data-slot='upload-zone-item']")].map((line) => line.textContent);

beforeEach(() => {
	DrivenXhr.sent = [];
	vi.stubGlobal("XMLHttpRequest", DrivenXhr);
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("UploadZone", () => {
	it("accepts the router's typed upload result and preserves its extra fields", async () => {
		const createUploadUrl: MediaRouter["createUploadUrl"] = async ({ filename }) => ({
			url: "https://r2.example.com/put",
			key: filename,
			id: "stored-id",
			visibility: "private",
		});
		const onComplete = vi.fn();
		render(
			<UploadZone
				getUploadUrl={(file) => createUploadUrl({ filename: file.name, contentType: file.type })}
				onComplete={onComplete}
			/>,
		);
		await choose(fileNamed("sample.png"));
		act(() => DrivenXhr.sent[0]?.finish());
		await act(settle);
		expect(onComplete.mock.calls[0]?.[0].target).toMatchObject({
			key: "sample.png",
			id: "stored-id",
			visibility: "private",
		});
	});

	it.each([
		["image/svg+xml", "icon.svg", "image/svg+xml"],
		[".jpg", "PHOTO.JPG", ""],
		[" IMAGE/* ", "cover.png", "image/png"],
		["*/*", "no-type", ""],
		["*", "archive.bin", "application/octet-stream"],
	])("accepts %s using file input rules", async (accept, name, type) => {
		const onReject = vi.fn();
		render(<UploadZone getUploadUrl={getUploadUrl} accept={[accept]} onReject={onReject} />);
		const file = fileNamed(name, type);
		await choose(file);
		expect(onReject).not.toHaveBeenCalled();
		expect(DrivenXhr.sent[0]?.body).toBe(file);
	});

	it("uploads a file chosen in the picker, shows its progress, and reports it stored", async () => {
		const onComplete = vi.fn();
		render(<UploadZone getUploadUrl={getUploadUrl} onComplete={onComplete} />);
		expect(screen.getByRole("button", { name: "Browse files" })).toBeTruthy();

		await choose(fileNamed("photo.png"));
		act(() => DrivenXhr.sent[0]?.progress(0.5));
		const bar = screen.getByRole("progressbar", { name: "Uploading photo.png" });
		expect(bar.getAttribute("aria-valuenow")).toBe("50");
		expect(lineTexts()[0]).toContain("50%");

		act(() => DrivenXhr.sent[0]?.finish(200));
		await act(settle);
		expect(lineTexts()[0]).toContain("Uploaded");
		expect(screen.queryByRole("progressbar")).toBeNull();
		expect(onComplete).toHaveBeenCalledWith(
			expect.objectContaining({ target: expect.objectContaining({ key: "media/photo.png" }) }),
		);
	});

	it("uploads only what `accept` lets through, and reports the rest", async () => {
		const onReject = vi.fn();
		render(<UploadZone getUploadUrl={getUploadUrl} accept="image/*" multiple onReject={onReject} />);
		await choose(fileNamed("photo.png"), fileNamed("notes.pdf", "application/pdf"));

		expect(lineTexts()).toHaveLength(1);
		expect(DrivenXhr.sent).toHaveLength(1);
		expect(onReject.mock.calls[0]?.[0]).toMatchObject([{ file: { name: "notes.pdf" }, reasons: ["file-type"] }]);
	});

	it("counts `maxFiles` across the files already in the zone", async () => {
		const onReject = vi.fn();
		render(<UploadZone getUploadUrl={getUploadUrl} multiple maxFiles={2} onReject={onReject} />);
		await choose(fileNamed("a.png"), fileNamed("b.png"));
		await choose(fileNamed("c.png"));

		expect(lineTexts()).toHaveLength(2);
		expect(onReject.mock.calls[0]?.[0]).toMatchObject([{ reasons: ["too-many-files"] }]);
	});

	it("replaces the file even with `maxFiles={1}`, without `multiple`", async () => {
		const onReject = vi.fn();
		render(<UploadZone getUploadUrl={getUploadUrl} maxFiles={1} onReject={onReject} />);
		await choose(fileNamed("old.png"));
		await choose(fileNamed("new.png"));

		expect(onReject).not.toHaveBeenCalled();
		expect(lineTexts()).toHaveLength(1);
		expect(lineTexts()[0]).toContain("new.png");
		expect(DrivenXhr.sent).toHaveLength(2);
	});

	it("takes its disabled state from a ui-sdk Field around it", async () => {
		render(
			<Field disabled>
				<UploadZone getUploadUrl={getUploadUrl} />
			</Field>,
		);
		expect((screen.getByRole("button", { name: "Browse files" }) as HTMLButtonElement).disabled).toBe(true);
		expect(screen.getByRole("group", { name: "File upload" }).hasAttribute("data-disabled")).toBe(true);
	});

	it("replaces the file in the zone with a new one, without `multiple`", async () => {
		render(<UploadZone getUploadUrl={getUploadUrl} />);
		await choose(fileNamed("old.png"));
		await choose(fileNamed("new.png"));

		expect(DrivenXhr.sent[0]?.isAborted).toBe(true);
		expect(lineTexts()).toHaveLength(1);
		expect(lineTexts()[0]).toContain("new.png");
	});

	it("cancels, retries and removes a file from its line's buttons", async () => {
		render(<UploadZone getUploadUrl={getUploadUrl} />);
		await choose(fileNamed("photo.png"));

		fireEvent.click(screen.getByRole("button", { name: "Cancel uploading photo.png" }));
		expect(DrivenXhr.sent[0]?.isAborted).toBe(true);
		expect(lineTexts()[0]).toContain("Canceled");

		fireEvent.click(screen.getByRole("button", { name: "Retry uploading photo.png" }));
		await act(settle);
		expect(DrivenXhr.sent).toHaveLength(2);

		fireEvent.click(screen.getByRole("button", { name: "Remove photo.png" }));
		expect(DrivenXhr.sent[1]?.isAborted).toBe(true);
		expect(screen.queryByRole("list")).toBeNull();
	});

	it("renders the parts it's given, each line from its state", async () => {
		render(
			<UploadZone getUploadUrl={getUploadUrl} multiple className="zone">
				<UploadZoneTrigger>Pick photos</UploadZoneTrigger>
				<UploadZoneList aria-label="Photos">
					<UploadZoneItem className="line">{({ name, status }) => `${name}: ${status}`}</UploadZoneItem>
				</UploadZoneList>
			</UploadZone>,
		);
		await choose(fileNamed("a.png"), fileNamed("b.png"));

		expect(screen.getByRole("button", { name: "Pick photos" })).toBeTruthy();
		expect(screen.getByRole("list", { name: "Photos" })).toBeTruthy();
		expect(screen.getAllByRole("listitem").map((line) => line.textContent)).toEqual([
			"a.png: uploading",
			"b.png: uploading",
		]);
		expect(document.querySelector(".zone")?.getAttribute("data-uploading")).toBe("");
	});

	it("lets go of its files when its file input does, like an agent clearing it", async () => {
		const agent = createAgent();
		render(<UploadZone getUploadUrl={getUploadUrl} multiple />);
		await choose(fileNamed("a.png"), fileNamed("b.png"));
		const input = agent.snapshot().find((component) => component.component === "file-input");
		const announcements = recordAnnouncements();

		// The bridge checks the change took, so React renders as in a browser here, outside `act`.
		const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
		environment.IS_REACT_ACT_ENVIRONMENT = false;
		const result = await agent.act({ steps: [{ ref: input?.ref ?? "", action: "clear", args: [] }] }).finally(() => {
			environment.IS_REACT_ACT_ENVIRONMENT = true;
		});
		expect(result).toMatchObject({ ok: true });
		expect(DrivenXhr.sent.every((put) => put.isAborted)).toBe(true);
		expect(lineTexts()).toEqual([]);
		// The file input tells its own removal; the zone doesn't tell it again.
		await heardSoon(announcements.removals, ["2 files removed."]);
		await heardAll();
		announcements.stop();
		expect(announcements.removals()).toEqual(["2 files removed."]);
	});

	it("tells what the file input takes and turns down in the zone's labels", async () => {
		const labels = {
			accepted: (count: number) => `${count} aceptados.`,
			rejected: (count: number) => `${count} rechazados.`,
		};
		render(<UploadZone getUploadUrl={getUploadUrl} multiple accept={["image/*"]} labels={labels} />);
		const announcements = recordAnnouncements();
		try {
			await choose(fileNamed("a.png"), fileNamed("b.png"), fileNamed("notes.txt", "text/plain"));
			await heardSoon(() => announcements.heard, ["2 aceptados. 1 rechazados."]);
		} finally {
			announcements.stop();
		}
	});

	it("tells each removal once, whether the zone or its file input made it", async () => {
		const controller = createUploadZoneController();
		const view = render(<UploadZone getUploadUrl={getUploadUrl} multiple controller={controller} />);
		await choose(fileNamed("a.png"), fileNamed("b.png"), fileNamed("c.png"));
		const announcements = recordAnnouncements();
		try {
			fireEvent.click(screen.getByRole("button", { name: "Remove a.png" }));
			await heardSoon(announcements.removals, ["a.png removed."]);
			await heardAll();
			expect(announcements.removals()).toEqual(["a.png removed."]);

			act(() => controller.clear());
			await heardSoon(announcements.removals, ["a.png removed.", "2 files removed."]);
			await heardAll();
			expect(announcements.removals()).toEqual(["a.png removed.", "2 files removed."]);

			// Without `multiple`, a new file replaces the one in the zone: the file input tells what it took.
			view.rerender(<UploadZone getUploadUrl={getUploadUrl} controller={controller} />);
			await choose(fileNamed("d.png"));
			await choose(fileNamed("e.png"));
			await heardAll();
			expect(announcements.removals()).toEqual(["a.png removed.", "2 files removed."]);
		} finally {
			announcements.stop();
		}
	});

	it("takes no files while disabled", async () => {
		render(<UploadZone getUploadUrl={getUploadUrl} disabled />);
		expect((screen.getByRole("button", { name: "Browse files" }) as HTMLButtonElement).disabled).toBe(true);
		await choose(fileNamed("photo.png"));

		expect(lineTexts()).toEqual([]);
	});
});

// Lines unmount through React here, which is the path focus recovery takes in an app.
describe("UploadZone focus", () => {
	async function press(button: HTMLElement) {
		act(() => button.focus());
		fireEvent.click(button);
		await act(settle);
	}
	const focusedName = () => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent;

	it("moves focus from Cancel to Retry and back", async () => {
		render(<UploadZone getUploadUrl={getUploadUrl} />);
		await choose(fileNamed("photo.png"));
		await press(screen.getByRole("button", { name: "Cancel uploading photo.png" }));
		expect(focusedName()).toBe("Retry uploading photo.png");

		await press(screen.getByRole("button", { name: "Retry uploading photo.png" }));
		expect(focusedName()).toBe("Cancel uploading photo.png");
	});

	it("hands a removed line's focus to the next Remove, the one before it, then the picker", async () => {
		render(<UploadZone getUploadUrl={getUploadUrl} multiple />);
		await choose(fileNamed("a.png"), fileNamed("b.png"), fileNamed("c.png"));

		await press(screen.getByRole("button", { name: "Remove b.png" }));
		expect(focusedName()).toBe("Remove c.png");
		await press(screen.getByRole("button", { name: "Remove c.png" }));
		expect(focusedName()).toBe("Remove a.png");
		await press(screen.getByRole("button", { name: "Remove a.png" }));
		expect(document.activeElement).toBe(screen.getByRole("button", { name: "Browse files" }));
	});

	it("is driven by a controller, and clearing it hands focus to the picker", async () => {
		const controller = createUploadZoneController();
		render(<UploadZone getUploadUrl={getUploadUrl} multiple controller={controller} />);
		act(() => controller.add([fileNamed("a.png"), fileNamed("b.png")]));
		await act(settle);
		expect(controller.getState()?.uploads.map((upload) => upload.name)).toEqual(["a.png", "b.png"]);

		act(() => screen.getByRole("button", { name: "Remove a.png" }).focus());
		act(() => controller.clear());
		await act(settle);
		expect(lineTexts()).toEqual([]);
		expect(document.activeElement).toBe(screen.getByRole("button", { name: "Browse files" }));
	});
});
