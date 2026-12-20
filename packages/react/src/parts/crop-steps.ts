import { useInsertionEffect, useLayoutEffect, useMemo, useRef } from "react";
import { type ImageCropperOptions, imageCropper } from "@ui-sdk/core/image-cropper";
import { usePrimitive } from "@ui-sdk/react/primitive";
import type { LayoutStep } from "./crop-layout";

type Instance = ReturnType<typeof imageCropper>;
type State = ReturnType<Instance["get"]>;
type Crop = NonNullable<State["crop"]>;
type Step = LayoutStep & {
	owner?: ImageCropperOptions;
	request?: Crop;
	preview?: State;
	crop?: Crop;
};

// Core beta.25 reads the rendered crop for every command in a controlled batch.
// Only the next synchronous command may use an unrendered proposal. Reads,
// callbacks and cancellations must still see the mounted controller's state.
export function useCropPrimitive(options: ImageCropperOptions) {
	const pending = useRef<Step | null>(null);
	const writing = useRef<Step | null>(null);
	const input: ImageCropperOptions = {
		...options,
		onCropChange(crop, details) {
			const step = writing.current;
			if (!step) pending.current = null;
			if (step) step.request = crop;
			options.onCropChange?.(crop, details);
			if (step && !details.canceled) step.crop = crop;
		},
	};
	const handle = usePrimitive(imageCropper, input);
	const { instance } = handle;
	const current = useRef(input);
	// A preceding sibling may issue a command from its layout effect before
	// the SDK has received these props. Expose the incoming options to
	// that command only. The SDK takes over in its own layout effect.
	useInsertionEffect(() => {
		current.current = input;
		const next = input.crop && instance.preview({ ...input, id: instance.id });
		pending.current = next?.crop ? { crop: next.crop, previous: next.crop, preview: next } : null;
	});
	useLayoutEffect(() => {
		// Keep a new command issued by a preceding sibling during this commit.
		if (pending.current?.preview) pending.current = null;
	});

	const feature = useMemo<Parameters<Instance["use"]>[0]>(
		() => ({
			slots: {},
			extend(api) {
				function track<Args extends unknown[]>(command: (api: Instance["api"]) => (...args: Args) => boolean) {
					const original = command(api);
					return (...args: Args) => {
						const owner = current.current;
						if (!owner.crop) return original(...args);
						const prior = pending.current;
						if (prior?.preview && prior.preview.src !== instance.get().src) return false;
						const outer = writing.current;
						// An owner may render more than once before its layout command.
						if (outer && !outer.rendered && outer.owner !== owner && outer.owner?.src === owner.src) {
							outer.rendered = prior?.previous ?? instance.get().crop ?? undefined;
							outer.confirmed = owner.crop === outer.request;
						}
						const step: Step = {
							owner,
							from: prior?.crop,
							previous: prior?.previous ?? instance.get().crop,
						};
						writing.current = step;
						try {
							const accepted = prior?.crop
								? continueStep(instance, owner, prior, (next) => command(next)(...args))
								: original(...args);
							if (accepted && step.crop && owner === current.current && pending.current === prior) {
								pending.current = step;
								queueMicrotask(() => {
									if (pending.current === step) pending.current = null;
								});
							}
							return accepted;
						} finally {
							writing.current = outer;
							if (step.followups) for (const notify of step.followups) notify();
						}
					};
				}
				api.setCrop = track((next) => next.setCrop);
				api.flip = track((next) => next.flip);
				api.setZoom = track((next) => next.setZoom);
				api.rotate = track((next) => next.rotate);
			},
		}),
		[instance],
	);
	useLayoutEffect(() => instance.use(feature), [instance, feature]);
	return { handle, writing };
}

// Let Core apply the same limits and transforms as a normal step. A separate
// view avoids exposing the provisional crop through the mounted controller.
function continueStep(
	instance: Instance,
	owner: ImageCropperOptions,
	prior: Step,
	run: (api: Instance["api"]) => boolean,
) {
	const state = instance.preview({ ...owner, id: instance.id }) ?? instance.get();
	const crop = prior.crop!;
	const step = imageCropper({
		id: `${instance.id}-step`,
		defaultCrop: crop,
		onCropChange: owner.onCropChange,
		onCropCommit: owner.onCropCommit,
	});
	try {
		return step.view({ ...state, crop }, () => run(step.api));
	} finally {
		step.destroy();
	}
}
