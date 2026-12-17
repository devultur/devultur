import type { ComponentProps, PointerEventHandler, ReactNode } from "react";
import { imageCropper } from "@ui-sdk/core/image-cropper";
import { ImageCropperHandle as Edge } from "@ui-sdk/react/image-cropper";
import { PartAttributesProvider } from "@ui-sdk/react/primitive";

type Action = PointerEventHandler<HTMLElement>;
function Group({ children, adjust }: { children: ReactNode; adjust: Action }) {
	return <section onPointerUp={adjust}>{children}</section>;
}
function edge(props: ComponentProps<"div">) {
	return <div {...props} onPointerUp={() => window.cropEvents.push("edge")} />;
}
export function RenderedEdge({
	changed,
	bubble,
	custom,
	individual,
	provided,
}: {
	changed: boolean;
	bubble: Action;
	custom: boolean;
	individual: boolean;
	provided: boolean;
}) {
	const top = <Edge key="n" position="n" {...(provided ? {} : { render: edge })} />;
	const west = <Edge key="w" position="w" />;
	const group = individual ? (
		<>
			<aside onPointerUp={bubble}>{top}</aside>
			{west}
		</>
	) : custom ? (
		<Group adjust={bubble}>
			{top}
			{west}
		</Group>
	) : (
		<div onPointerUp={bubble}>
			{top}
			{west}
		</div>
	);
	const children = changed ? (
		group
	) : (
		<>
			{top}
			{west}
		</>
	);
	if (!provided) return children;
	return (
		<PartAttributesProvider
			primitive={imageCropper}
			attributes={(slot, props) => ({ ...props, "data-theme": slot, ...(slot === "handle" ? { render: edge } : {}) })}
		>
			{children}
		</PartAttributesProvider>
	);
}
