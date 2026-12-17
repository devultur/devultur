import type { PointerEventHandler, ReactNode } from "react";
import { ImageCropperHandle as Edge } from "@ui-sdk/react/image-cropper";

type Action = PointerEventHandler<HTMLElement>;
function Group({ children, adjust }: { children: ReactNode; adjust: Action }) {
	return <section onPointerUp={adjust}>{children}</section>;
}
export function RenderedEdge({ changed, bubble, custom }: { changed: boolean; bubble: Action; custom: boolean }) {
	const top = (
		<Edge
			key="n"
			position="n"
			render={(props) => <div {...props} onPointerUp={() => window.cropEvents.push("edge")} />}
		/>
	);
	const west = <Edge key="w" position="w" />;
	if (!changed)
		return (
			<>
				{top}
				{west}
			</>
		);
	if (custom)
		return (
			<Group adjust={bubble}>
				{top}
				{west}
			</Group>
		);
	return (
		<div onPointerUp={bubble}>
			{top}
			{west}
		</div>
	);
}
