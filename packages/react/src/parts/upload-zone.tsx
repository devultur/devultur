"use client";

import * as React from "react";
// The upload zone as parts: `@devultur/primitives`' uploadZone rendered in React. ui-sdk's file input takes the files
// (the picker, drops, pastes, `accept` and size checks, announcements) and hands them to the zone, which uploads each
// one; ui-sdk's progress shows how far it got. Style it by `data-slot` and `data-status`, or with `className` and
// `render`.
import {
	type UploadZoneItemState,
	type UploadZoneOptions,
	type UploadZoneState,
	uploadZone,
} from "@devultur/primitives";
import { FileInput, FileInputDropzone, FileInputTrigger, formatFileSize } from "@ui-sdk/react/file-input";
import { type PartProps, usePart, usePrimitive } from "@ui-sdk/react/primitive";
import { Progress, ProgressIndicator, ProgressTrack } from "@ui-sdk/react/progress";

type FileInputProps = React.ComponentProps<typeof FileInput>;

/** What ui-sdk's file input checks as files come in, and what it tells screen readers. */
type FileRules = Pick<
	FileInputProps,
	"accept" | "maxFiles" | "maxSize" | "minSize" | "validate" | "onReject" | "directory" | "capture" | "announcement"
>;

type UploadZoneProps = UploadZoneOptions &
	FileRules &
	Omit<PartProps<"div", UploadZoneState>, keyof UploadZoneOptions | keyof FileRules>;

// The file input only takes files in: the zone holds them, so its own value stays empty.
const NO_FILES: File[] = [];

const UploadId = React.createContext<string | null>(null);

function useUploadId(part: string, own: string | undefined): string {
	const listed = React.useContext(UploadId);
	const id = own ?? listed;
	if (!id) throw new Error(`${part} must be used inside <UploadZoneList>, or be given a value.`);
	return id;
}

// `maxFiles` counts the files in the zone, as ui-sdk's does for the files it holds.
const roomFor = (maxFiles: number | undefined, { uploads }: UploadZoneState) =>
	maxFiles === undefined ? undefined : Math.max(0, maxFiles - uploads.length);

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
	const handle = usePrimitive(uploadZone, {
		getUploadUrl,
		onComplete,
		onError,
		multiple: isMultiple,
		concurrency,
		disabled,
		labels,
		controller,
	});
	const content = (state: UploadZoneState) => (
		<FileInput
			value={NO_FILES}
			onValueChange={(_files, { added }) => handle.api.add(added)}
			multiple={isMultiple}
			directory={directory}
			accept={accept}
			maxFiles={roomFor(maxFiles, state)}
			maxSize={maxSize}
			minSize={minSize}
			validate={validate}
			onReject={onReject}
			capture={capture}
			disabled={disabled}
			announcement={announcement}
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
		<UploadZoneProgress />
		<span data-name="upload-zone-actions">
			<UploadZoneCancel />
			<UploadZoneRetry />
			<UploadZoneRemove />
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
function UploadZoneProgress({ value, children, ...props }: LineProps<"div">) {
	const id = useUploadId("UploadZoneProgress", value);
	return usePart(uploadZone, "progress", { value: id }, { ...props, children: children ?? progressBar }, "div");
}

/** Stops the upload, keeping it listed; present while it waits or uploads. */
function UploadZoneCancel({ value, children, ...props }: LineProps<"button">) {
	const id = useUploadId("UploadZoneCancel", value);
	const content = children ?? (({ labels }: UploadZoneItemState) => labels.cancel);
	return usePart(uploadZone, "cancel", { value: id }, { ...props, children: content }, "button");
}

/** Uploads it again, with a new URL; present once it failed or was canceled. */
function UploadZoneRetry({ value, children, ...props }: LineProps<"button">) {
	const id = useUploadId("UploadZoneRetry", value);
	const content = children ?? (({ labels }: UploadZoneItemState) => labels.retry);
	return usePart(uploadZone, "retry", { value: id }, { ...props, children: content }, "button");
}

/** Takes it out of the list, canceling it if it's uploading. A stored file stays stored. */
function UploadZoneRemove({ value, children, ...props }: LineProps<"button">) {
	const id = useUploadId("UploadZoneRemove", value);
	const content = children ?? (({ labels }: UploadZoneItemState) => labels.remove);
	return usePart(uploadZone, "remove", { value: id }, { ...props, children: content }, "button");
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
	UploadZoneCancel,
	UploadZoneDropzone,
	UploadZoneItem,
	UploadZoneList,
	UploadZoneProgress,
	UploadZoneRemove,
	UploadZoneRetry,
	UploadZoneTrigger,
};
