import { cloneElement, type PointerEventHandler, type ReactElement } from "react";
import { imageCropper } from "@ui-sdk/core/image-cropper";
import { ImageCropperHandle as Edge } from "@ui-sdk/react/image-cropper";
import { PartAttributesProvider } from "@ui-sdk/react/primitive";
import type { OwnerFixture } from "../fixtures";

type Action = PointerEventHandler<HTMLElement>;
type Controls = { children: ReactElement<{ onPointerUp?: Action }>[]; adjust: Action };
function Wrap({ children, adjust }: Controls) {
	return <div onPointerUp={adjust}>{children}</div>;
}
function Clone({ children, adjust }: Controls) {
	return <div>{children.map((child) => cloneElement(child, { onPointerUp: adjust }))}</div>;
}
function Theme({ children }: { children: React.ReactNode }) {
	return (
		<PartAttributesProvider primitive={imageCropper} attributes={(name, props) => ({ ...props, "data-theme": name })}>
			{children}
		</PartAttributesProvider>
	);
}
function Exterior({ children, adjust }: { children: ReactElement; adjust: Action }) {
	return <article onPointerUp={adjust}>{children}</article>;
}
function Shell({ children }: { children: ReactElement }) {
	return <aside>{children}</aside>;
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
	if (fixture.includes("BoundaryPath")) {
		const member = fixture.includes("PathMember");
		const subgroup = fixture.includes("PathSubgroup");
		const edge = (
			<Edge key="n" position="n" onPointerUp={member && changed ? () => window.cropEvents.push("edge") : undefined} />
		);
		const sibling = cloneElement(west, { onPointerUp: stale });
		if (subgroup)
			return (
				<Theme>
					{changed ? (
						<Wrap adjust={bubble}>
							<div>
								{edge}
								{sibling}
							</div>
							{south}
						</Wrap>
					) : (
						<>
							{edge}
							{sibling}
							{south}
						</>
					)}
				</Theme>
			);
		const body = member ? (
			<article onPointerUp={bubble}>
				<Exterior adjust={() => window.cropEvents.push("member")}>{edge}</Exterior>
				{sibling}
			</article>
		) : (
			<article>
				<Clone adjust={bubble}>
					{edge}
					{sibling}
				</Clone>
			</article>
		);
		return (
			<Theme>
				{south}
				{changed ? (
					body
				) : (
					<>
						{edge}
						{sibling}
					</>
				)}
			</Theme>
		);
	}
	if (fixture.includes("BoundaryAside"))
		return (
			<Theme>
				{changed ? (
					<div>
						<aside onPointerUp={bubble}>{north}</aside>
						{west}
					</div>
				) : (
					north
				)}
			</Theme>
		);
	if (fixture.includes("BoundaryExterior")) {
		if (!changed)
			return (
				<>
					{south}
					{north}
					{west}
				</>
			);
		const stop = fixture.includes("Stop");
		const inner: Action = (event) => {
			const live =
				event.currentTarget.isConnected && document.querySelectorAll('[data-slot="image-cropper-handle"]').length === 3;
			window.cropEvents.push(live ? "inner" : "disconnected");
			if (stop) {
				event.stopPropagation();
				bubble(event);
			}
		};
		const content = fixture.includes("Container") ? (
			<Wrap adjust={inner}>
				<aside>{north}</aside>
				<aside>{west}</aside>
			</Wrap>
		) : (
			<Clone adjust={inner}>
				{north}
				{west}
			</Clone>
		);
		return (
			<>
				{south}
				<Exterior adjust={stop ? stale : bubble}>{content}</Exterior>
			</>
		);
	}
	if (fixture.includes("BoundaryCreate"))
		return (
			<Theme>
				{changed ? (
					<div onPointerUp={bubble}>
						{north}
						{west}
					</div>
				) : (
					north
				)}
			</Theme>
		);
	if (fixture.includes("BoundaryMigrate"))
		return (
			<>
				<div key="left" onPointerUp={stale}>
					{!changed && north}
					{west}
					<Edge position="e" />
				</div>
				<div key="right" onPointerUp={bubble}>
					{south}
					{changed && north}
					<Edge position="ne" />
				</div>
			</>
		);
	if (fixture.includes("BoundaryShell"))
		return (
			<>
				{south}
				{changed ? (
					<Shell>
						<Clone adjust={bubble}>
							{north}
							{west}
						</Clone>
					</Shell>
				) : (
					<>
						{north}
						{west}
					</>
				)}
			</>
		);
	if (fixture.includes("SoloMember")) {
		const nested = fixture.includes("Wrapped");
		const adjust = changed ? bubble : stale;
		const control = (
			<Edge
				position="n"
				render={
					nested ? undefined : fixture.includes("Function") ? (
						(props) => <div {...props} onPointerUp={adjust} />
					) : (
						<div onPointerUp={adjust} />
					)
				}
			/>
		);
		const first = nested ? <aside>{control}</aside> : control;
		const last = nested ? <aside>{west}</aside> : west;
		if (!changed)
			return (
				<>
					{first}
					{last}
				</>
			);
		return (
			<Wrap adjust={nested ? bubble : () => {}}>
				{first}
				{last}
			</Wrap>
		);
	}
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
