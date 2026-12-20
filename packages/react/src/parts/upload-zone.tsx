"use client";

// The upload zone as parts: `@devultur/primitives`' uploadZone rendered in React. ui-sdk's file input takes the files
// (the picker, drops, pastes, `accept`, size and count checks, announcements) and holds the zone's files as its value;
// the zone uploads each one, and ui-sdk's progress shows how far it got. Style it by `data-slot` and `data-status`, or
// with `className` and `render`.

import * as React from "react";
import {
	describeFileChange,
	type UploadZoneItemState,
	type UploadZoneOptions,
	type UploadZoneState,
	uploadZone,
} from "@devultur/primitives";
import { useFieldControl } from "@ui-sdk/react/field";
import { FileInput, FileInputDropzone, FileInputTrigger, formatFileSize } from "@ui-sdk/react/file-input";
import { type PartProps, usePart, usePrimitive } from "@ui-sdk/react/primitive";
import { Progress, ProgressIndicator, ProgressTrack } from "@ui-sdk/react/progress";

type FileInputProps = React.ComponentProps<typeof FileInput>;

/** What ui-sdk's file input checks as files come in, and what it tells screen readers. */
type FileRules = Pick<
	FileInputProps,
	"accept" | "maxFiles" | "maxSize" | "minSize" | "validate" | "onReject" | "directory" | "capture" | "announcement"
>;

export type UploadZoneProps = UploadZoneOptions &
	FileRules &
	Omit<PartProps<"div", UploadZoneState>, keyof UploadZoneOptions | keyof FileRules>;

const UploadId = React.createContext<string | null>(null);

function useUploadId(part: string, own: string | undefined): string {
	const listed = React.useContext(UploadId);
	const id = own ?? listed;
	if (!id) throw new Error(`${part} must be used inside <UploadZoneList>, or be given a value.`);
	return id;
}

// The zone's files, in order: the file input's value, so its `maxFiles` and single-file replacement count them.
const filesIn = (state: UploadZoneState, fileOf: (id: string) => File | undefined) =>
	state.uploads.flatMap((upload) => fileOf(upload.id) ?? []);

/**
 * The zone's root: holds its uploads, and ui-sdk's file input for `UploadZoneDropzone` and `UploadZoneTrigger`.
 * Without children it renders a drop zone with a button and the list; a function as `children` gets its state.
 */
function UploadZone({
	getUploadUrl,
	onComplete,
	onError,
	multiple,
	concurrency,
	disabled,
	labels,
	controller,
	accept,
	maxFiles,
	maxSize,
	minSize,
	validate,
	onReject,
	directory,
	capture,
	announcement,
	children,
	...props
}: UploadZoneProps) {
	const isMultiple = Boolean(multiple || directory);
	// Inside a ui-sdk `Field`, a disabled field disables the zone, as it does the file input.
	const field = useFieldControl();
	const isDisabled = Boolean(disabled || field?.disabled);
	const handle = usePrimitive(uploadZone, {
		getUploadUrl,
		onComplete,
		onError,
		multiple: isMultiple,
		concurrency,
		disabled: isDisabled,
		labels,
		controller,
	});
	const { api } = handle;
	// Files the file input lets go of (replaced without `multiple`, or removed through its controller) leave the zone.
	const handleFilesChange = (_files: File[], { added, removed }: { added: File[]; removed: File[] }) => {
		for (const file of removed) {
			const id = api.internal.idOf(file);
			if (id) api.internal.forget(id);
		}
		if (added.length > 0) api.add(added);
	};
	const content = (state: UploadZoneState) => (
		<FileInput
			value={filesIn(state, api.fileOf)}
			onValueChange={handleFilesChange}
			multiple={isMultiple}
			directory={directory}
			accept={accept}
			maxFiles={maxFiles}
			maxSize={maxSize}
			minSize={minSize}
			validate={validate}
			onReject={onReject}
			capture={capture}
			disabled={isDisabled}
			announcement={announcement ?? ((change) => describeFileChange(change, state.labels))}
		>
			{typeof children === "function" ? children(state) : (children ?? <ZoneContent state={state} />)}
		</FileInput>
	);
	return usePart(handle, "root", {}, { ...props, children: content }, "div");
}

function ZoneContent({ state }: { state: UploadZoneState }) {
	return (
		<>
			<UploadZoneDropzone>
				<span>{state.labels.dropzone}</span>
				<UploadZoneTrigger>{state.labels.browse}</UploadZoneTrigger>
			</UploadZoneDropzone>
			<UploadZoneList />
		</>
	);
}

/** Takes files dropped on it, or pasted while focus is inside it. ui-sdk's `FileInputDropzone`. */
const UploadZoneDropzone = FileInputDropzone;

/** Opens the file picker. ui-sdk's `FileInputTrigger`: keep one beside a drop zone for keyboard users. */
const UploadZoneTrigger = FileInputTrigger;

/** The uploads, rendering its children once for each (an `UploadZoneItem` by default). Present while there are any. */
function UploadZoneList({
	children,
	...props
}: Omit<PartProps<"div", UploadZoneState>, "children"> & { children?: React.ReactNode }) {
	const template = children ?? <UploadZoneItem />;
	const lines = ({ uploads }: UploadZoneState) =>
		uploads.map((upload) => (
			<UploadId.Provider key={upload.id} value={upload.id}>
				{template}
			</UploadId.Provider>
		));
	return usePart(uploadZone, "list", {}, { ...props, children: lines }, "div");
}

type LineProps<T extends "div" | "button"> = { value?: string } & PartProps<T, UploadZoneItemState>;

const lineContent = (upload: UploadZoneItemState) => (
	<>
		<span data-name="upload-zone-name">{upload.name}</span>{" "}
		<span data-name="upload-zone-status">
			{upload.status === "uploading" ? `${upload.percent}%` : upload.labels[upload.status]}
			{` · ${formatFileSize(upload.size)}`}
		</span>{" "}
		<UploadZoneItemProgress />
		<span data-name="upload-zone-actions">
			<UploadZoneItemCancel />
			<UploadZoneItemRetry />
			<UploadZoneItemRemove />
		</span>
	</>
);

/**
 * One upload, with `data-status` (`queued`, `uploading`, `done`, `failed`, `canceled`). Shows its name, status and size,
 * its progress and its buttons; a function as `children` gets `{ name, size, status, percent, error, key, file, … }`.
 */
function UploadZoneItem({ value, children, ...props }: LineProps<"div">) {
	const id = useUploadId("UploadZoneItem", value);
	const element = usePart(uploadZone, "item", { value: id }, { ...props, children: children ?? lineContent }, "div");
	return <UploadId.Provider value={id}>{element}</UploadId.Provider>;
}

const progressBar = ({ percent, name, labels }: UploadZoneItemState) => (
	<Progress value={percent} aria-label={labels.progressFile(name)}>
		<ProgressTrack>
			<ProgressIndicator />
		</ProgressTrack>
	</Progress>
);

/** The upload's progress, while it waits or uploads: ui-sdk's `Progress`. A function as `children` replaces it. */
function UploadZoneItemProgress({ value, children, ...props }: LineProps<"div">) {
	const id = useUploadId("UploadZoneItemProgress", value);
	return usePart(uploadZone, "item-progress", { value: id }, { ...props, children: children ?? progressBar }, "div");
}

/** Stops the upload, keeping it listed; present while it waits or uploads. */
function UploadZoneItemCancel({ value, children, ...props }: LineProps<"button">) {
	const id = useUploadId("UploadZoneItemCancel", value);
	const content = children ?? (({ labels }: UploadZoneItemState) => labels.cancel);
	return usePart(uploadZone, "item-cancel", { value: id }, { ...props, children: content }, "button");
}

/** Uploads it again, with a new URL; present once it failed or was canceled. */
function UploadZoneItemRetry({ value, children, ...props }: LineProps<"button">) {
	const id = useUploadId("UploadZoneItemRetry", value);
	const content = children ?? (({ labels }: UploadZoneItemState) => labels.retry);
	return usePart(uploadZone, "item-retry", { value: id }, { ...props, children: content }, "button");
}

/** Takes it out of the list, canceling it if it's uploading. A stored file stays stored. */
function UploadZoneItemRemove({ value, children, ...props }: LineProps<"button">) {
	const id = useUploadId("UploadZoneItemRemove", value);
	const content = children ?? (({ labels }: UploadZoneItemState) => labels.remove);
	return usePart(uploadZone, "item-remove", { value: id }, { ...props, children: content }, "button");
}

export {
	createUploadZoneController,
	defaultUploadZoneLabels,
	type UploadStatus,
	type UploadTarget,
	type UploadZoneController,
	type UploadZoneItemState,
	type UploadZoneLabels,
	type UploadZoneOptions,
	type UploadZoneState,
	type UploadZoneUpload,
} from "@devultur/primitives";
export { formatFileSize } from "@ui-sdk/react/file-input";
export {
	UploadZone,
	UploadZoneDropzone,
	UploadZoneItem,
	UploadZoneItemCancel,
	UploadZoneItemProgress,
	UploadZoneItemRemove,
	UploadZoneItemRetry,
	UploadZoneList,
	UploadZoneTrigger,
};
