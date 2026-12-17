// An upload zone as a primitive: the files someone adds, each uploading with its progress, and buttons to cancel,
// retry or remove it. Choosing, dropping and pasting files is ui-sdk's file input, which an adapter puts inside the
// root: its value is the zone's files, its additions go to `add` and its removals to `remove`.
import { createController, definePrimitive, selects } from "@ui-sdk/core";
import { createUploadZoneApi, type UploadZoneApi } from "./api";
import {
	initialUploadZoneState,
	isActive,
	type UploadZoneItemState,
	type UploadZoneOptions,
	type UploadZoneState,
} from "./state";

export { describeFileChange, type FileChange } from "./announce-ended";
export type { UploadZoneApi } from "./api";
export {
	defaultUploadZoneLabels,
	type UploadStatus,
	type UploadTarget,
	type UploadZoneItemState,
	type UploadZoneLabels,
	type UploadZoneOptions,
	type UploadZoneState,
	type UploadZoneUpload,
} from "./state";

/** The zone's api, as a controller holds it: its reads are undefined until the zone is on the page, and once it goes. */
export type UploadZoneController = Omit<UploadZoneApi, "internal" | "getState"> & {
	getState: () => UploadZoneState | undefined;
};

/** A handle to drive an upload zone from outside its parts. Pass it as the root's `controller`. */
export function createUploadZoneController(): UploadZoneController {
	return createController<UploadZoneController>();
}

const flag = (isOn: boolean) => (isOn ? "" : undefined);

type Line = { value: string };

const uploadIn = (state: UploadZoneState, id: string) => state.uploads.find((upload) => upload.id === id);

const itemStateOf = (state: UploadZoneState, id: string, api: UploadZoneApi | undefined): UploadZoneItemState => {
	const upload = uploadIn(state, id) ?? {
		id,
		name: "",
		size: 0,
		type: "",
		status: "canceled" as const,
		key: null,
		error: null,
	};
	const percent = upload.status === "done" ? 100 : (state.progress[id] ?? 0);
	return { ...upload, percent, file: api?.fileOf(id) ?? null, isActive: isActive(upload), labels: state.labels };
};

const isActiveIn = (state: UploadZoneState, id: string) => {
	const upload = uploadIn(state, id);
	return upload !== undefined && isActive(upload);
};

// A line's progress ticks reach that line's parts only.
const ownProgress = /* @__PURE__ */ selects<UploadZoneState, UploadZoneApi, Line>({
	progress: ({ props }) => [props.value],
});

// A button on a line: named for its file, and disabled with the zone.
const lineButton = (state: UploadZoneState, id: string, nameOf: (name: string) => string) => ({
	type: "button",
	"aria-label": nameOf(uploadIn(state, id)?.name ?? ""),
	disabled: flag(state.disabled),
});

// Pure: an app that imports something else from this package leaves the primitive out.
export const uploadZone = /* @__PURE__ */ definePrimitive({
	name: "upload-zone",
	options: {
		getUploadUrl: "action",
		onComplete: "callback",
		onError: "callback",
		multiple: "boolean",
		concurrency: "number",
		disabled: "boolean",
		labels: "value",
		controller: "value",
	},
	// What an agent's snapshot shows: every file and its status, and how far each upload got.
	controlled: ["uploads", "progress"],
	live: ["progress"],
	state: (options: UploadZoneOptions) => initialUploadZoneState(options),
	sync: (options: UploadZoneOptions) => ({ disabled: options.disabled ?? false }),
	api: (context): UploadZoneApi => createUploadZoneApi(context),
	slots: (slot) => ({
		root: slot<object, UploadZoneState>({
			role: "group",
			state: (state) => state,
			attrs: (state) => ({
				"aria-label": state.labels.zone,
				"data-uploading": flag(state.uploads.some(isActive)),
				"data-disabled": flag(state.disabled),
			}),
		}),
		list: slot<object, UploadZoneState>({
			role: "list",
			present: (state) => state.uploads.length > 0,
			state: (state) => state,
			attrs: (state) => ({ "aria-label": state.labels.uploads }),
		}),
		item: slot<Line, UploadZoneItemState>({
			props: { value: "string" },
			role: "listitem",
			present: (state, { props }) => uploadIn(state, props.value) !== undefined,
			selects: ownProgress,
			state: (state, { props, api }) => itemStateOf(state, props.value, api),
			attrs: (state, { props }) => {
				const status = uploadIn(state, props.value)?.status;
				return { "data-status": status, "aria-busy": status === "uploading" ? "true" : undefined };
			},
			bind: (el, part) => part.api.internal.lines.bind(el, part),
		}),
		// The bar itself is the adapter's: ui-sdk's progress, from this part's state.
		"item-progress": slot<Line, UploadZoneItemState>({
			props: { value: "string" },
			selects: ownProgress,
			present: (state, { props }) => isActiveIn(state, props.value),
			state: (state, { props, api }) => itemStateOf(state, props.value, api),
		}),
		"item-cancel": slot<Line, UploadZoneItemState>({
			props: { value: "string" },
			present: (state, { props }) => isActiveIn(state, props.value),
			press: ({ api, props }) => api.cancel(props.value),
			state: (state, { props, api }) => itemStateOf(state, props.value, api),
			attrs: (state, { props }) => lineButton(state, props.value, state.labels.cancelFile),
			bind: (el, part) => part.api.internal.buttons.bind(el, part),
		}),
		"item-retry": slot<Line, UploadZoneItemState>({
			props: { value: "string" },
			present: (state, { props }) => {
				const status = uploadIn(state, props.value)?.status;
				return status === "failed" || status === "canceled";
			},
			press: ({ api, props }) => api.retry(props.value),
			state: (state, { props, api }) => itemStateOf(state, props.value, api),
			attrs: (state, { props }) => lineButton(state, props.value, state.labels.retryFile),
			bind: (el, part) => part.api.internal.buttons.bind(el, part),
		}),
		"item-remove": slot<Line, UploadZoneItemState>({
			props: { value: "string" },
			present: (state, { props }) => uploadIn(state, props.value) !== undefined,
			press: ({ api, props }) => api.remove(props.value),
			state: (state, { props, api }) => itemStateOf(state, props.value, api),
			attrs: (state, { props }) => lineButton(state, props.value, state.labels.removeFile),
		}),
	}),
	agent: { actions: ["cancel", "retry", "remove"] },
});
