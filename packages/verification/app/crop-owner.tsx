import {
	type MouseEventHandler,
	memo,
	type PointerEventHandler,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";
import { createImageCropperController, ImageCropper } from "@devultur/react";
import {
	ImageCropperHandle as DevulturHandle,
	ImageCropperImage,
	ImageCropperViewport,
} from "@devultur/react/image-cropper";
import { ImageCropperHandle } from "@ui-sdk/react/image-cropper";
import type { OwnerFixture } from "../fixtures";
import { confirmControls, DefaultHandle, ForwardedHandle, Layout, layoutExample, TopHandle } from "./crop-controls";
import { ownerChange } from "./crop-depth";
import { rootElement } from "./crop-host";
import { ownerSettings } from "./crop-public";
import { markedPhoto, parentAdjusts } from "./crop-resolved";
import { scopeRoot } from "./crop-scope";
import { themePanel } from "./crop-theme";

const MemoHandle = memo(DevulturHandle);
const MemoSdk = memo(ImageCropperHandle);
const customHandles: Partial<
	Record<OwnerFixture, React.ComponentType<React.ComponentProps<typeof ImageCropperHandle>>>
> = {
	cropMemoHandle: MemoHandle,
	cropMemoSdk: MemoSdk,
	cropForwardedHandler: ForwardedHandle,
	cropForwardFocus: ForwardedHandle,
};

export function CropOwner({ fixture }: { fixture: OwnerFixture }) {
	const [source] = useState(markedPhoto);
	const [controller] = useState(createImageCropperController);
	const [events] = useState<string[]>([]);
	const [files] = useState<File[]>([]);
	const [locked, setLocked] = useState(false);
	const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
	window.cropper = controller;
	window.cropEvents = events;
	window.cropFiles = files;
	const stopImmediately = useCallback(
		(event: PointerEvent) => {
			if (!(event.target as Element).closest?.('[data-slot="image-cropper-handle"]')) return;
			event.stopImmediatePropagation();
			if (fixture === "cropDocumentNext" || fixture === "cropAncestorNext") {
				events.push("stopped");
				return;
			}
			const y = event.clientX === 501 ? 41 : 44;
			events.push("immediate");
			setCrop({ x: 100, y, width: 800, height: 540 - y });
		},
		[events, fixture],
	);
	useEffect(() => {
		if (fixture !== "cropImmediateDocument" && fixture !== "cropDocumentNext") return;
		document.addEventListener("pointerup", stopImmediately);
		return () => document.removeEventListener("pointerup", stopImmediately);
	}, [fixture, stopImmediately]);
	const interrupt: PointerEventHandler<HTMLElement> = (event) => stopImmediately(event.nativeEvent);
	const Handle = customHandles[fixture] ?? ImageCropperHandle;
	const functional = fixture === "cropFunctionHandler" || (fixture !== "cropForwardFocus" && !!customHandles[fixture]);
	const inside = fixture.startsWith("cropInside");
	const NestedHandle = fixture === "cropInsideForward" ? ForwardedHandle : ImageCropperHandle;
	const custom = crop.y === 59 ? (props: React.ComponentProps<"div">) => <div {...props} /> : undefined;
	const nativeCapture = fixture === "cropNativeCapture";
	const subsequent = fixture === "cropDocumentNext" || fixture === "cropAncestorNext";
	const handleStop: PointerEventHandler<HTMLElement> = (event) => {
		if (!(event.target as Element).closest('[data-slot="image-cropper-handle"]')) return;
		events.push("native");
		if (event.altKey) event.nativeEvent.stopImmediatePropagation();
		else event.nativeEvent.stopPropagation();
	};
	const handleEdit: MouseEventHandler<HTMLElement> = (event) => {
		if (!(event.target as Element).closest('[data-slot="image-cropper-handle"]')) return;
		const y = event.clientX === 501 ? 41 : 44;
		events.push("edit");
		setCrop({ x: 100, y, width: 800, height: 540 - y });
	};
	const retired = fixture === "cropRetiredHandler" || functional;
	const keyed = fixture === "cropKeyedHandler";
	const capture =
		fixture.startsWith("cropSlot") ||
		fixture.startsWith("cropTheme") ||
		fixture.startsWith("cropShared") ||
		fixture === "cropDropRender" ||
		fixture === "cropChangeRender" ||
		fixture === "cropLayoutBubble" ||
		fixture === "cropWrapperDefault" ||
		inside ||
		keyed ||
		retired ||
		fixture === "cropCaptureSwap" ||
		fixture === "cropCaptureRemove" ||
		fixture.startsWith("cropRemove");
	const swapped = crop.y === 44;
	const [pendingRoot, setPendingRoot] = useState(false);
	const changeRoot =
		fixture.startsWith("cropThemeResolvedHostRoot") || fixture.startsWith("cropThemeResolvedHostScope");
	const rootChanged = swapped || (pendingRoot && crop.y === 39);
	const dropHandler = changeRoot && fixture.endsWith("Remove");
	const handleRelease: PointerEventHandler<HTMLElement> = (event) => {
		if (!(event.target as Element).closest('[data-slot="image-cropper-handle"]')) return;
		events.push(capture ? "capture" : "up");
		if (event.clientX === 501) event.stopPropagation();
		if (event.clientX === 502 && fixture.startsWith("cropThemeResolved") && !dropHandler) return;
		const update = () => setCrop({ x: 100, y: 44, width: 800, height: 496 });
		// A capture handler can render immediately, before the bubble listeners run.
		if (capture) flushSync(update);
		else update();
	};
	const stale: PointerEventHandler<HTMLElement> = (event) => {
		if (!(event.target as Element).closest('[data-slot="image-cropper-handle"]')) return;
		events.push("stale");
		setCrop(changeRoot ? { ...crop, y: 46, height: 494 } : { ...crop, y: crop.y - 1, height: crop.height + 1 });
	};
	const bubble = () => events.push("bubble");
	const Tag = swapped && fixture !== "cropSlotKey" ? "section" : "div";
	const slot = (
		<Tag key={fixture === "cropSlotKey" ? String(swapped) : "slot"} onPointerUp={swapped ? undefined : stale} />
	);
	const handleBubble: PointerEventHandler<HTMLElement> = (event) => {
		if (!(event.target as Element).closest('[data-slot="image-cropper-handle"]')) return;
		events.push("bubble");
		setCrop({ x: 100, y: 45, width: 800, height: 495 });
	};
	const edge = (
		<Handle
			key="edge"
			position="n"
			render={
				functional ? (
					(props) => <div {...props} onPointerUp={swapped ? undefined : stale} />
				) : keyed ? (
					<div onPointerUp={swapped ? bubble : stale} />
				) : fixture === "cropFocusHandle" || fixture === "cropForwardFocus" ? (
					custom
				) : undefined
			}
			onPointerUp={fixture === "cropHandleEdit" ? handleRelease : undefined}
		/>
	);
	const decoration = <span key="decoration" />;
	function handleLayout() {
		switch (fixture) {
			case "cropDropRender":
				return (
					<ForwardedHandle
						position="n"
						render={swapped ? undefined : (props) => <div {...props} onPointerUp={stale} />}
					/>
				);
			case "cropChangeRender":
				return (
					<ForwardedHandle
						position="n"
						render={
							swapped ? (props) => <section {...props} onPointerUp={handleBubble} /> : <div onPointerUp={stale} />
						}
					/>
				);
			case "cropSlotKey":
			case "cropSlotTag":
				return <ImageCropperHandle position="n" render={slot} />;
			case "cropSlotFunction":
				return (
					<ImageCropperHandle
						position="n"
						render={(props) => <Tag {...props} onPointerUp={swapped ? undefined : stale} />}
					/>
				);
			case "cropSlotFixed":
				return <TopHandle render={(props) => <Tag {...props} onPointerUp={swapped ? undefined : stale} />} />;
			case "cropSlotForward":
				return <ForwardedHandle position="n" render={slot} />;
			case "cropLayoutBubble":
				return <Layout render={(children) => <Tag>{children}</Tag>}>{edge}</Layout>;
			case "cropWrapperDefault":
				return <DefaultHandle position="n" render={undefined} onBubble={handleBubble} />;
			case "cropOmittedFocus":
				return <ForwardedHandle position="n" {...(custom ? { render: custom } : {})} />;
		}
		if (fixture === "cropGridFrame") return null;
		if (!keyed) return (fixture !== "cropCaptureRemove" || !swapped) && edge;
		if (swapped) return [decoration, edge];
		return crop.y === 39 ? edge : [edge, decoration];
	}
	const nestedControls = inside ? (
		<>
			<ImageCropperImage alt="Test photo" />
			{fixture === "cropInsideFixedPosition" ? (
				<TopHandle onPointerUp={handleBubble} render={(props) => <Tag {...props} />} />
			) : fixture === "cropInsideFixedElement" ? (
				<TopHandle render={(props) => <Tag {...props} onPointerUp={swapped ? handleBubble : stale} />} />
			) : (
				<NestedHandle position="n" onPointerUp={handleBubble} render={(props) => <Tag {...props} />} />
			)}
		</>
	) : null;
	const viewportRenders: Partial<Record<OwnerFixture, React.ComponentProps<typeof ImageCropperViewport>["render"]>> = {
		cropInsideFixedPosition: (props) => <div {...props}>{nestedControls}</div>,
		cropInsideFixedElement: <div>{nestedControls}</div>,
		cropInsideFunction: (props) => <div {...props}>{nestedControls}</div>,
		cropInsideForward: (props) => <div {...props}>{nestedControls}</div>,
		cropInsideElement: <div>{nestedControls}</div>,
		cropFocusViewport: custom,
		cropSlotViewport: slot,
	};
	const nextY = useRef<number | null>(null);
	const stopAtRoot: PointerEventHandler<HTMLElement> = (event) => {
		if (!(event.target as Element).closest('[data-slot="image-cropper-handle"]')) return;
		event.nativeEvent.stopImmediatePropagation();
		nextY.current = event.clientX === 501 ? 41 : 44;
	};
	function handleNext() {
		const y = nextY.current;
		if (y === null) return;
		nextY.current = null;
		events.push("edit");
		setCrop({ x: 100, y, width: 800, height: 540 - y });
	}
	const nextHandlers =
		fixture === "cropNextInput"
			? {
					onMouseUp: handleNext,
					onKeyUp: handleNext,
					onFocus: handleNext,
					onBlur: handleNext,
					onPointerCancel: handleNext,
					onContextMenu: handleNext,
				}
			: undefined;
	const rootHandlers: Partial<Record<OwnerFixture, PointerEventHandler<HTMLElement>>> = {
		cropNextInput: stopAtRoot,
		cropThemeCaptureProps: handleBubble,
		cropThemeDoubleClick: handleBubble,
		cropThemeParentAdd: handleBubble,
		cropThemeParentDrop: handleBubble,
		cropLayoutBubble: handleBubble,
		cropInsideDropSection: handleBubble,
		cropInsideDropKey: handleBubble,
		cropNativeBubble: handleStop,
		cropImmediateBubble: interrupt,
		cropRetiredHandler: swapped ? undefined : stale,
		cropCaptureSwap: bubble,
		cropCaptureRemove: bubble,
		cropRemovePlain: bubble,
		cropRemoveFrame: bubble,
	};
	const ancestorHandlers: Partial<Record<OwnerFixture, PointerEventHandler<HTMLElement>>> = {
		cropNextInput: () => events.push("ancestor"),
		cropAncestorNext: interrupt,
		cropNativeBubble: handleEdit,
		cropAncestorEdit: handleRelease,
	};
	const captureHandler = nativeCapture ? handleStop : fixture === "cropImmediateCapture" ? interrupt : undefined;
	return (
		<div
			onPointerDownCapture={changeRoot ? (event) => setPendingRoot(event.clientX === 502) : undefined}
			onPointerUp={ancestorHandlers[fixture]}
		>
			<ImageCropper
				src={source}
				controller={controller}
				crop={crop}
				onCropChange={ownerChange(fixture, setCrop)}
				outputFormat="png"
				onCropCommit={(next, details) => events.push(`${details.reason}:${next.y}:${next.height}`)}
				render={scopeRoot(fixture, rootChanged, handleBubble, stale) ?? rootElement(fixture, rootChanged)}
				{...nextHandlers}
				{...ownerSettings(fixture)}
				onDoubleClick={subsequent ? handleEdit : undefined}
				onPointerUpCapture={capture ? handleRelease : captureHandler}
				onPointerUp={parentAdjusts(fixture) ? handleBubble : rootHandlers[fixture]}
				onCrop={(file) => {
					files.push(file);
				}}
			>
				{themePanel(fixture, crop.y, stale, handleBubble) ?? layoutExample(fixture, swapped, stale, handleBubble) ?? (
					<ImageCropperViewport
						render={viewportRenders[fixture]}
						onPointerUpCapture={nativeCapture ? handleEdit : undefined}
						onPointerUp={fixture === "cropViewportEdit" ? handleRelease : undefined}
					>
						{!inside && <ImageCropperImage alt="Test photo" />}
						{!inside && handleLayout()}
					</ImageCropperViewport>
				)}
				{confirmControls(fixture, locked, () => setLocked(!locked))}
			</ImageCropper>
		</div>
	);
}
