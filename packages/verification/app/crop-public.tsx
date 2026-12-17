import { type ComponentProps, forwardRef, type PointerEventHandler } from "react";
import type { ImageCropperProps } from "@devultur/react";
import {
	ImageCropperHandle,
	ImageCropperImage,
	ImageCropperSelection,
	ImageCropperViewport,
} from "@ui-sdk/react/image-cropper";
import type { OwnerFixture } from "../fixtures";

type Action = PointerEventHandler<HTMLElement>;
type EdgeProps = ComponentProps<typeof ImageCropperHandle>;
function Fixed(props: EdgeProps) {
	return <ImageCropperHandle {...props} position="n" />;
}
const Forward = forwardRef<HTMLDivElement, EdgeProps>((props, ref) => <ImageCropperHandle {...props} ref={ref} />);
export function PublicControls({
	fixture,
	changed,
	bubble,
	stale,
}: {
	fixture: OwnerFixture;
	changed: boolean;
	bubble: Action;
	stale: Action;
}) {
	const handler = changed
		? fixture.endsWith("Remove")
			? undefined
			: bubble
		: fixture.endsWith("Add")
			? undefined
			: stale;
	const multiple = fixture.includes("Multiple");
	const Edge = fixture.includes("Fixed") ? Fixed : fixture.includes("Forward") ? Forward : ImageCropperHandle;
	const edge = <ImageCropperHandle position="n" />;
	function part() {
		if (fixture.includes("ScopeSelection"))
			return <ImageCropperSelection onPointerUp={handler}>{edge}</ImageCropperSelection>;
		if (fixture.includes("ScopeViewport"))
			return (
				<ImageCropperViewport onPointerUp={handler}>
					<ImageCropperImage alt="Photo" />
					{edge}
				</ImageCropperViewport>
			);
		return <Edge position="n" onPointerUp={handler} />;
	}
	const group = <div>{fixture.includes("Depth") && changed ? <aside>{part()}</aside> : part()}</div>;
	const sibling = <div onPointerUp={stale}>{multiple ? <Edge position="s" onPointerUp={stale} /> : null}</div>;
	return changed ? (
		<>
			{sibling}
			{group}
		</>
	) : (
		<>
			{group}
			{sibling}
		</>
	);
}

function recordCapture() {
	window.cropEvents.push("capture");
}
function recordRelease() {
	window.cropEvents.push("up");
}
function Defaults({
	onPointerUpCapture = recordCapture,
	onPointerUp = recordRelease,
	...props
}: ComponentProps<"div">) {
	return <div {...props} onPointerUpCapture={onPointerUpCapture} onPointerUp={onPointerUp} />;
}
export function ownerSettings(fixture: OwnerFixture): Pick<ImageCropperProps, "render" | "mode"> {
	if (fixture === "cropDefaultRoot") return { render: <Defaults /> };
	if (fixture === "cropFunctionRoot")
		return { render: (props) => <div onPointerUpCapture={recordCapture} onPointerUp={recordRelease} {...props} /> };
	if (fixture === "cropGridFrame") return { mode: "frame" };
	return {};
}
