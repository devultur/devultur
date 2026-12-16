import type { PointerEventHandler } from "react";
import { ImageCropperHandle } from "@ui-sdk/react/image-cropper";
export function TopHandle(props: Omit<React.ComponentProps<typeof ImageCropperHandle>, "position">) {
	return <ImageCropperHandle {...props} position="n" />;
}
export function ForwardedHandle(props: React.ComponentProps<typeof ImageCropperHandle>) {
	return <ImageCropperHandle {...props} />;
}
export function Layout({
	children,
	render,
}: {
	children: React.ReactNode;
	render: (children: React.ReactNode) => React.ReactNode;
}) {
	return render(children);
}
export function DefaultHandle({
	onBubble,
	render = <div onPointerUp={onBubble} />,
	...props
}: React.ComponentProps<typeof ImageCropperHandle> & { onBubble: PointerEventHandler<HTMLElement> }) {
	return <ImageCropperHandle {...props} render={render} />;
}
