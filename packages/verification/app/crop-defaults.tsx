import { type ComponentProps, memo } from "react";
import type { ImageCropperProps } from "@devultur/react";
import { ImageCropperHandle as DevulturHandle } from "@devultur/react/image-cropper";
import { ImageCropperHandle } from "@ui-sdk/react/image-cropper";
import type { OwnerFixture } from "../fixtures";
import { ForwardedHandle } from "./crop-controls";

const MemoHandle = memo(DevulturHandle);
const MemoSdk = memo(ImageCropperHandle);
export const customHandles: Partial<
	Record<OwnerFixture, React.ComponentType<React.ComponentProps<typeof ImageCropperHandle>>>
> = {
	cropMemoHandle: MemoHandle,
	cropMemoSdk: MemoSdk,
	cropForwardedHandler: ForwardedHandle,
	cropForwardFocus: ForwardedHandle,
};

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
	if (fixture.startsWith("cropGridFrame") || fixture === "cropInterruptedPan") return { mode: "frame" };
	return {};
}
