import { useContext, useSyncExternalStore } from "react";
import { ImageCropperHandle as Handle } from "@ui-sdk/react/image-cropper";
import { CropperContext, handleMinimum } from "./crop-bounds";

const subscribeToNothing = () => () => {};

export const ImageCropperHandle: typeof Handle = (props) => {
	const instance = useContext(CropperContext);
	const vertical = props.position === "n" || props.position === "s";
	const minimum = useSyncExternalStore(
		instance?.subscribe ?? subscribeToNothing,
		() => handleMinimum(instance, vertical),
		() => undefined,
	);
	return <Handle aria-valuemin={minimum} {...props} />;
};
