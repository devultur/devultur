import { cloneElement, type PointerEventHandler, type ReactElement } from "react";
import { ImageCropperHandle as Edge } from "@ui-sdk/react/image-cropper";
import type { OwnerFixture } from "../fixtures";

type Action = PointerEventHandler<HTMLElement>;
type Controls = { children: ReactElement<{ onPointerUp?: Action }>[]; adjust: Action };
function Wrap({ children, adjust }: Controls) {
	return <div onPointerUp={adjust}>{children}</div>;
}
function Clone({ children, adjust }: Controls) {
	return <div>{children.map((child) => cloneElement(child, { onPointerUp: adjust }))}</div>;
}
export function BoundaryGroup({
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
	const local = fixture.includes("BoundaryLocal");
	const north = (
		<Edge
			key={local && !changed ? "edge" : "top"}
			position="n"
			onPointerUp={local ? (changed ? bubble : stale) : undefined}
		/>
	);
	const south = <Edge key="edge" position="s" onPointerUp={stale} />;
	const west = <Edge key="west" position="w" />;
	if (fixture.includes("Solo")) {
		if (!changed)
			return (
				<>
					{north}
					{west}
				</>
			);
		if (fixture.includes("SoloDiv"))
			return (
				<div onPointerUp={bubble}>
					{north}
					{west}
				</div>
			);
		const Parent = fixture.includes("SoloClone") ? Clone : Wrap;
		return (
			<Parent adjust={bubble}>
				{north}
				{west}
			</Parent>
		);
	}
	if (local)
		return (
			<>
				<div>
					{north}
					{west}
				</div>
				<div>
					{south}
					<Edge position="e" />
				</div>
			</>
		);
	if (!changed && fixture.includes("JoinSwitch"))
		return (
			<>
				{south}
				<Wrap adjust={stale}>
					{north}
					{west}
				</Wrap>
			</>
		);
	if (!changed)
		return (
			<>
				{south}
				{north}
				{west}
			</>
		);
	const Group = fixture.includes("JoinWrap") ? Wrap : Clone;
	return (
		<>
			{south}
			<Group adjust={bubble}>
				{north}
				{west}
			</Group>
		</>
	);
}
