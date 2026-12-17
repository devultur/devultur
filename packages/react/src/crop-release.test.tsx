// @vitest-environment jsdom

import { startTransition, useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { sourceOf } from "@ui-sdk/core";
import { cropImage } from "@ui-sdk/core/image";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, expect, it, vi } from "vitest";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "./index";

vi.mock("@ui-sdk/core/image", () => ({ cropImage: vi.fn(async () => new File(["crop"], "photo.png")) }));

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.clearAllMocks();
});

const pointer = {
	pointerId: 1,
	pointerType: "mouse",
	isPrimary: true,
	button: 0,
	buttons: 1,
	clientX: 500,
	clientY: 100,
};

async function move(clientY: number, pointerType = "mouse") {
	fireEvent.pointerMove(document, { ...pointer, clientY, pointerType });
	await act(async () => {
		await new Promise(requestAnimationFrame);
	});
}

async function start(
	controlled: boolean,
	options: {
		pointerType?: string;
		save?: Promise<void>;
		restoreY?: number;
		releaseWithKey?: boolean;
		restoreDuring?: "change" | "up" | "batched" | "substitute";
	} = {},
) {
	const { pointerType = "mouse", restoreY, releaseWithKey, restoreDuring } = options;
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
	const controller = createImageCropperController();
	const commits = vi.fn();
	function Editor() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
		function restore() {
			if (restoreY === undefined) return;
			const next = { x: 100, y: restoreY, width: 800, height: 540 - restoreY };
			if (restoreDuring === "up" || restoreDuring === "change") flushSync(() => setCrop(next));
			else setCrop(next);
		}
		const handleChange: NonNullable<ImageCropperProps["onCropChange"]> = (next, details) => {
			if (restoreY !== undefined && restoreDuring !== "up" && next.y === 30) {
				if (restoreDuring !== "substitute") details.cancel();
				restore();
				return;
			}
			setCrop(next);
		};
		return (
			<ImageCropper
				src="/photo.png"
				controller={controller}
				crop={controlled ? crop : undefined}
				onCropChange={controlled ? handleChange : undefined}
				onPointerUp={restoreDuring === "up" ? restore : undefined}
				onCropCommit={(next, details) => {
					commits(next, details);
					const save = options.save;
					if (details.reason === "step-key" && save)
						startTransition(async () => {
							await save;
						});
				}}
				onDoubleClick={() => setCrop({ x: 100, y: 20, width: 800, height: 520 })}
				onCrop={vi.fn()}
			/>
		);
	}
	render(<Editor />);
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	const top = screen.getByRole("slider", { name: "Top edge" });
	fireEvent.pointerDown(top, { ...pointer, pointerType });
	await move(82, pointerType);
	act(() => {
		fireEvent.keyDown(top, { key: "ArrowUp" });
		if (releaseWithKey) fireEvent.pointerUp(document, { ...pointer, clientY: 82, buttons: 0 });
	});
	await act(settle);
	expect(controller.getCrop()).toMatchObject({ y: 41, height: 499 });
	if (releaseWithKey) expect(commits.mock.calls.at(-1)?.[1].reason).toBe("step-key");
	commits.mockClear();
	return { controller, commits, top };
}

it.each(
	[true, false].flatMap((controlled) => [81, 79].map((clientY) => ({ controlled, clientY }))),
)("commits the released crop at $clientY (controlled=$controlled)", async ({ controlled, clientY }) => {
	const { controller, commits } = await start(controlled);
	await move(95);
	expect(controller.getCrop()).toMatchObject({ y: 55, height: 485 });
	const last = { ...pointer, clientY };
	act(() => {
		fireEvent.pointerMove(document, last);
		fireEvent.pointerUp(document, { ...last, buttons: 0 });
	});
	await act(settle);
	const final = { y: clientY - 40, height: 580 - clientY };
	expect(controller.getCrop()).toMatchObject(final);
	// Returning to the keyboard edit must not save it twice.
	expect(commits).toHaveBeenCalledTimes(clientY === 81 ? 0 : 1);
	if (clientY !== 81)
		expect(commits).toHaveBeenCalledWith(controller.getCrop(), expect.objectContaining({ reason: "drag" }));
	fireEvent.click(screen.getByRole("button", { name: "Crop image" }));
	await act(settle);
	expect(cropImage).toHaveBeenCalledWith("/photo.png", expect.objectContaining(final), expect.anything());
});

it.each(["mouse", "touch", "pen"])("uses the SDK source for a synthetic %s release", async (pointerType) => {
	const { commits } = await start(false, { pointerType });
	const last = { ...pointer, pointerType, clientY: 70 };
	const up = createEvent.pointerUp(document, { ...last, buttons: 0 });
	fireEvent.pointerMove(document, last);
	fireEvent(document, up);
	await act(settle);
	expect(sourceOf(up)).toBe("programmatic");
	expect(commits).toHaveBeenCalledOnce();
	expect(commits.mock.calls[0]![1]).toMatchObject({ event: up, reason: "drag", source: sourceOf(up) });
});

it.each(["+", "r", "setCrop"])("does not commit %s again when the pointer is released", async (action) => {
	const { controller, commits, top } = await start(false);
	if (action === "setCrop")
		act(() => {
			controller.setCrop({ ...controller.getCrop()!, x: 75 });
		});
	else fireEvent.keyDown(top, { key: action });
	await act(settle);
	const last = controller.getCrop();
	expect(commits).toHaveBeenCalledOnce();
	fireEvent.pointerUp(document, { ...pointer, clientY: 82, buttons: 0 });
	await act(settle);
	expect(commits).toHaveBeenCalledOnce();
	expect(commits.mock.calls[0]![0]).toEqual(last);
	expect(controller.getCrop()).toEqual(last);
});

it.each([
	41, 44,
])("releases the owner's restored selection at y=%i instead of a discarded preview", async (restoreY) => {
	const { controller, commits } = await start(true, { restoreY });
	await move(95);
	expect(controller.getCrop()).toMatchObject({ y: 55, height: 485 });
	await move(70);
	const restored = { y: restoreY, height: 540 - restoreY };
	expect(controller.getCrop()).toMatchObject(restored);
	fireEvent.pointerUp(document, { ...pointer, clientY: 70, buttons: 0 });
	await act(settle);
	expect(commits).toHaveBeenCalledTimes(restoreY === 41 ? 0 : 1);
	if (restoreY !== 41)
		expect(commits).toHaveBeenCalledWith(controller.getCrop(), expect.objectContaining({ reason: "drag" }));
	fireEvent.click(screen.getByRole("button", { name: "Crop image" }));
	await act(settle);
	expect(cropImage).toHaveBeenCalledWith("/photo.png", expect.objectContaining(restored), expect.anything());
});

it("does not resave the stale controlled crop when a key and release share a render", async () => {
	await start(true, { releaseWithKey: true });
});

it.each(
	(["change", "up"] as const).flatMap((restoreDuring) =>
		[41, 44].flatMap((restoreY) => [true, false].map((withPreview) => ({ restoreDuring, restoreY, withPreview }))),
	),
)("honors a synchronous $restoreDuring replacement at $restoreY (preview=$withPreview)", async ({
	restoreDuring,
	restoreY,
	withPreview,
}) => {
	const { controller, commits, top } = await start(true, { restoreDuring, restoreY });
	if (withPreview) await move(95);
	const last = { ...pointer, clientY: 70 };
	act(() => {
		if (restoreDuring === "change") fireEvent.pointerMove(top, last);
		fireEvent.pointerUp(top, { ...last, buttons: 0 });
	});
	await act(settle);
	const restored = { y: restoreY, height: 540 - restoreY };
	expect(controller.getCrop()).toMatchObject(restored);
	expect(commits).toHaveBeenCalledTimes(restoreY === 41 ? 0 : 1);
	if (restoreY !== 41)
		expect(commits).toHaveBeenCalledWith(controller.getCrop(), expect.objectContaining({ reason: "drag" }));
	fireEvent.click(screen.getByRole("button", { name: "Crop image" }));
	await act(settle);
	expect(cropImage).toHaveBeenCalledWith("/photo.png", expect.objectContaining(restored), expect.anything());
});

it.each([
	79, 81,
])("uses the controlled crop if pointerup follows the SDK callback in one frame at %i", async (clientY) => {
	const { controller, commits } = await start(true);
	await move(95);
	expect(controller.getCrop()).toMatchObject({ y: 55, height: 485 });
	const last = { ...pointer, clientY };
	await act(async () => {
		fireEvent.pointerMove(document, last);
		await new Promise<void>((done) =>
			requestAnimationFrame(() => {
				fireEvent.pointerUp(document, { ...last, buttons: 0 });
				done();
			}),
		);
	});
	await act(settle);
	const final = { y: clientY - 40, height: 580 - clientY };
	expect(controller.getCrop()).toMatchObject(final);
	expect(commits).toHaveBeenCalledTimes(clientY === 81 ? 0 : 1);
	if (clientY === 79)
		expect(commits).toHaveBeenCalledWith(controller.getCrop(), expect.objectContaining({ reason: "drag" }));
	fireEvent.click(screen.getByRole("button", { name: "Crop image" }));
	await act(settle);
	expect(cropImage).toHaveBeenCalledWith("/photo.png", expect.objectContaining(final), expect.anything());
});

it.each(
	(["batched", "substitute"] as const).flatMap((restoreDuring) =>
		[41, 44].map((restoreY) => ({ restoreDuring, restoreY })),
	),
)("honors the $restoreDuring selection at y=$restoreY from the final change", async ({ restoreDuring, restoreY }) => {
	const { controller, commits, top } = await start(true, { restoreDuring, restoreY });
	await move(95);
	const last = { ...pointer, clientY: 70 };
	act(() => {
		fireEvent.pointerMove(top, last);
		fireEvent.pointerUp(top, { ...last, buttons: 0 });
	});
	await act(settle);
	const final = { y: restoreY, height: 540 - restoreY };
	expect(controller.getCrop()).toMatchObject(final);
	expect(commits).toHaveBeenCalledTimes(restoreY === 41 ? 0 : 1);
	if (restoreY === 44)
		expect(commits).toHaveBeenCalledWith(controller.getCrop(), expect.objectContaining({ reason: "drag" }));
	fireEvent.click(screen.getByRole("button", { name: "Crop image" }));
	await act(settle);
	expect(cropImage).toHaveBeenCalledWith("/photo.png", expect.objectContaining(final), expect.anything());
});

it.each([
	false,
	true,
])("does not include a later controlled crop in a pending keyboard save (moved=%s)", async (moved) => {
	let finish!: () => void;
	const save = new Promise<void>((resolve) => {
		finish = resolve;
	});
	const { controller, commits, top } = await start(true, { save });
	try {
		if (moved) await move(95);
		fireEvent.pointerUp(top, { ...pointer, clientY: moved ? 95 : 82, buttons: 0 });
		await act(settle);
		const released = controller.getCrop()!;
		expect(released.y).toBe(moved ? 55 : 41);
		fireEvent.click(screen.getByRole("button", { name: "Crop image" }));
		await act(settle);
		expect(cropImage).toHaveBeenCalledWith(
			"/photo.png",
			expect.objectContaining({ y: released.y, height: released.height }),
			expect.anything(),
		);
		fireEvent.doubleClick(top);
		await act(settle);
		expect(controller.getCrop()?.y).toBe(20);
	} finally {
		await act(async () => {
			finish();
			await save;
		});
	}
	expect(commits.mock.calls.map(([selection]) => selection.y)).toEqual(moved ? [55] : []);
});
