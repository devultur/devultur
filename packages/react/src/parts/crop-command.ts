import { type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react";
import { sourceOf } from "@ui-sdk/core";
import type {
	ImageCropperCropChangeDetails,
	ImageCropperCropCommitDetails,
	ImageCropperOptions,
	imageCropper,
} from "@ui-sdk/core/image-cropper";
import { type Crop, sameCrop } from "./crop-geometry";
import type { PointerStart } from "./crop-gesture";
import { type LayoutStep, splitLayout } from "./crop-layout";

export type CommandPhoto = { src: string | undefined };
export function useCommandPhoto(src: CommandPhoto["src"]) {
	// A URL can become active again after the owner switched photos.
	const photo = useMemo(() => ({ src }), [src]);

	const currentPhoto = useRef(photo);
	useLayoutEffect(() => {
		currentPhoto.current = photo;
	}, [photo]);
	return { photo, currentPhoto };
}
type Reason = ImageCropperCropCommitDetails["reason"];
export type ProposedEdit = {
	previous: Crop | null;
	next: Crop;
	origin: Crop | null;
	reason: Reason;
	photo: CommandPhoto;
	event?: Event;
	pendingZoom?: ProposedEdit;
};
// The slider and wheel coalesce several changes. Keep their first accepted
// rectangle so a return to it will not trigger a redundant save.
export function proposedEdit(
	prior: ProposedEdit | null,
	previous: Crop | null,
	next: Crop,
	details: ImageCropperCropChangeDetails,
	{ photo, controller }: { photo: CommandPhoto; controller: boolean },
): ProposedEdit {
	const { reason, event } = details;
	const series = !controller && (reason === "wheel" || reason === "zoom-input");
	const origin = series && prior?.reason === reason && prior.photo === photo ? prior.origin : previous;
	const pendingZoom =
		prior?.photo === photo && !series
			? (prior.pendingZoom ?? (prior.reason === "wheel" || prior.reason === "zoom-input" ? prior : undefined))
			: undefined;
	return { next, previous, origin, reason, photo, event, pendingZoom };
}

// Keyboard and button actions run in an event. A controller command
// can also originate in an effect, where React cannot flush synchronously.
export function isCommand(reason: Reason) {
	return (
		reason === "step-key" ||
		reason === "zoom-key" ||
		reason === "rotate-key" ||
		reason === "rotate-press" ||
		reason === "flip-press" ||
		reason === "imperative"
	);
}
type Instance = ReturnType<typeof imageCropper>;
type Commit = NonNullable<ImageCropperOptions["onCropCommit"]>;
// beta.25 omits commit when the raw final proposal equals the press.
// End the series even then, using the actual controlled selection.
export function useCommandTracking(
	instance: Instance,
	proposal: RefObject<ProposedEdit | null>,
	commit: Commit,
	pointer: RefObject<Map<string, PointerStart>>,
	rejectedSource?: string,
) {
	// A source that was declined must be proposed again if the user
	// returns before its replacement finishes loading.
	useLayoutEffect(() => {
		const { src, cropFor, natural } = instance.get();
		if (!natural && cropFor !== undefined && cropFor === rejectedSource && src !== cropFor)
			instance.part("root").store.set({ cropFor: undefined });
	});
	const latest = useRef(commit);

	const issuing = useRef(false);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	useLayoutEffect(() => {
		latest.current = commit;
	}, [commit]);
	const feature = useMemo<Parameters<Instance["use"]>[0]>(() => {
		function finish(reason: "wheel" | "zoom-input", event: Event) {
			const pending = proposal.current;
			if (!pending || pending.reason !== reason) return;
			proposal.current = null;
			const { crop, src } = instance.get();
			if (!crop || pending.photo.src !== src || sameCrop(crop, pending.origin)) return;
			if (reason === "wheel") latest.current(crop, { reason, event: event as WheelEvent, source: sourceOf(event) });
			else latest.current(crop, { reason, event, source: sourceOf(event) });
		}
		return {
			slots: {},
			extend(api) {
				// Public commands may carry any event and reason. Track their synchronous
				// scope, including nested commands, rather than classifying by the label.
				function track<Args extends unknown[]>(write: (...args: Args) => boolean) {
					return (...args: Args) => {
						const previous = issuing.current;
						issuing.current = true;
						try {
							return write(...args);
						} finally {
							issuing.current = previous;
						}
					};
				}
				api.setCrop = track(api.setCrop);
				api.setZoom = track(api.setZoom);
				api.rotate = track(api.rotate);
				api.flip = track(api.flip);
				const { internal } = api;
				const { zoomInput, zoomCommit, wheel, viewportPointerdown, selectionPointerdown } = internal;
				function beforePress(event: PointerEvent) {
					if (instance.get().dragging || event.defaultPrevented || event.button !== 0) return;
					const pending = proposal.current;
					if (pending?.reason === "wheel" || pending?.reason === "zoom-input")
						finish(pending.reason, pending.event ?? event);
				}
				internal.viewportPointerdown = (event, element) => {
					if (instance.get().mode === "frame") beforePress(event);
					viewportPointerdown(event, element);
				};
				internal.selectionPointerdown = (event, element, edge) => {
					if (instance.get().mode === "box") beforePress(event);
					selectionPointerdown(event, element, edge);
				};
				internal.zoomInput = (event, element) => {
					const pending = proposal.current;
					if (pending?.reason === "wheel") finish("wheel", pending.event ?? event);
					zoomInput(event, element);
				};
				internal.zoomCommit = (event) => {
					zoomCommit(event);
					finish("zoom-input", event);
				};
				internal.wheel = (event, element) => {
					const pending = proposal.current;
					if (pending?.reason === "zoom-input") finish("zoom-input", pending.event ?? event);
					wheel(event, element);
					clearTimeout(timer.current);
					// The SDK ends its wheel series after 300 ms of inactivity. Its timer
					// is registered first and consumes the proposal if it emits a commit.
					timer.current = setTimeout(() => finish("wheel", event), 300);
				};
			},
		};
	}, [instance, proposal]);
	useLayoutEffect(() => {
		instance.use(feature);
		// beta.25 has one shared commit slot for pointer and zoom. A source
		// transition invalidates the old series even if its URL later returns.
		let previous = instance.get();
		const unsubscribe = instance.subscribe(() => {
			const current = instance.get();
			// A stationary contact never took ownership of a zoom.
			const contact = Array.from(pointer.current.values()).at(-1);
			const ended = previous.dragging && !current.dragging && contact?.moved;
			if (previous.src !== current.src || ended) {
				clearTimeout(timer.current);
				const reason = proposal.current?.reason;
				if (reason === "wheel" || reason === "zoom-input") proposal.current = null;
			}
			previous = current;
		});
		return () => {
			unsubscribe();
			clearTimeout(timer.current);
		};
	}, [instance, feature, proposal, pointer]);
	return issuing;
}

type CommandCommit = { edit: ProposedEdit; details: ImageCropperCropCommitDetails };

// The SDK runs every command and cancellation synchronously. React can
// render the resulting controlled selection once for several commands.
export function useControllerCompletion(
	instance: Instance,
	proposal: RefObject<ProposedEdit | null>,
	notify: Commit,
	{
		photo,
		writing,
		controlled,
	}: { photo: CommandPhoto; writing: RefObject<LayoutStep | null>; controlled: ImageCropperOptions["crop"] },
) {
	const [queued, setPending] = useState<CommandCommit[]>([]);
	const newest = useRef<CommandCommit | null>(null);
	useLayoutEffect(() => {
		const last = queued.at(-1);
		if (!last) return;
		// A flush during the next request has not delivered its commit yet.
		if (writing.current?.from === last.edit.next) return;
		// An earlier sibling may enqueue its next step in the same layout phase.
		setPending((entries) => entries.filter((entry) => !queued.includes(entry)));
		const { edit } = last;
		const { src, crop } = instance.get();
		if (!crop || edit.photo !== photo || src !== photo.src) return;
		const { batch: pending, commit } = splitLayout(
			writing.current,
			queued.filter((entry) => entry.edit.photo === photo),
			(entry) => ({ next: entry.edit.next, details: entry.details }),
			notify,
			sameCrop,
		);
		if (!pending.length) return;
		if (!crop || (proposal.current !== edit && proposal.current !== newest.current?.edit && !sameCrop(crop, edit.next)))
			return;
		if (proposal.current === edit)
			proposal.current = edit.photo === photo && sameCrop(crop, edit.previous) ? (edit.pendingZoom ?? null) : null;
		if (edit.photo !== photo || src !== photo.src || crop === edit.previous) return;
		if (sameCrop(crop, edit.previous) && controlled !== edit.next) return;
		const match = pending.reduce(
			(previous, entry, index) => (entry.edit.photo === photo && sameCrop(crop, entry.edit.next) ? index : previous),
			-1,
		);
		const accepted = match < 0 ? pending.length - 1 : match;
		for (const prior of pending.slice(0, accepted)) {
			if (prior.edit.photo === photo) commit(prior.edit.next, prior.details);
		}
		const { details } = pending[accepted]!;
		commit(crop, details);
	}, [queued, instance, proposal, notify, photo, writing, controlled]);
	return (entry: CommandCommit) => {
		newest.current = entry;
		setPending((previous) => [...previous, entry]);
	};
}

export function proposeCrop(
	onCropChange: ImageCropperOptions["onCropChange"],
	crop: Crop,
	details: Extract<ImageCropperCropCommitDetails, { reason: "image-load" | "drag" }>,
) {
	let cancelled = false;
	onCropChange?.(
		{ ...crop },
		{
			...details,
			cancel: () => {
				cancelled = true;
			},
			get canceled() {
				return cancelled;
			},
		},
	);
	return !cancelled;
}
