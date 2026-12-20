import {
	type ComponentProps,
	cloneElement,
	Fragment,
	forwardRef,
	type PointerEventHandler,
	type ReactElement,
} from "react";
import {
	ImageCropperHandle,
	ImageCropperImage,
	ImageCropperSelection,
	ImageCropperViewport,
} from "@ui-sdk/react/image-cropper";
import type { OwnerFixture } from "../fixtures";
import { BoundaryGroup } from "./crop-boundary-group";
import { RenderedEdge } from "./crop-rendered-edge";

type Action = PointerEventHandler<HTMLElement>;
type EdgeProps = ComponentProps<typeof ImageCropperHandle>;
function Fixed(props: EdgeProps) {
	return <ImageCropperHandle {...props} position="n" />;
}
const Forward = forwardRef<HTMLDivElement, EdgeProps>((props, ref) => <ImageCropperHandle {...props} ref={ref} />);
function Layout({ children }: { children: ReactElement }) {
	return <aside>{children}</aside>;
}
function North({ onPointerUp }: { onPointerUp: Action }) {
	return <ImageCropperHandle position="n" onPointerUp={onPointerUp} />;
}
function Shared({ children, adjust }: { children: ReactElement<{ onPointerUp?: Action }>[]; adjust: Action }) {
	return <div>{children.map((child) => cloneElement(child, { onPointerUp: adjust }))}</div>;
}
function Icon() {
	return <i />;
}
function Attach({
	children,
	adjust,
	compose,
}: {
	children: ReactElement<{ onPointerUp?: Action }>;
	adjust: Action;
	compose: boolean;
}) {
	return cloneElement(children, {
		onPointerUp: compose
			? (event) => {
					children.props.onPointerUp?.(event);
					adjust(event);
				}
			: adjust,
	});
}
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
	const compose = fixture.includes("PublicCompose");
	const attach = fixture.includes("PublicAttach") || compose;
	const detach = fixture.includes("PublicDetach");
	const wrapped = (changed && attach) || (!changed && detach);
	const handler =
		wrapped && compose
			? () => {
					window.cropEvents.push("child");
				}
			: wrapped
				? undefined
				: changed
					? fixture.endsWith("Remove")
						? undefined
						: bubble
					: fixture.endsWith("Add")
						? undefined
						: stale;
	if (fixture.includes("PublicBoundarySoloRenderEdge"))
		return (
			<RenderedEdge
				changed={changed}
				bubble={bubble}
				custom={fixture.includes("Custom")}
				individual={fixture.includes("Individual")}
				provided={fixture.includes("Provided")}
			/>
		);
	if (fixture.includes("PublicBoundary"))
		return <BoundaryGroup fixture={fixture} changed={changed} bubble={bubble} stale={stale} />;
	const multiple = fixture.includes("Multiple") && !fixture.includes("MultipleGroup");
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
	if (fixture.includes("PublicSharedKeys") || fixture.includes("PublicNested")) {
		const north = <ImageCropperHandle key="edge" position="n" onPointerUp={handler} />;
		const south = <ImageCropperHandle key="edge" position="s" onPointerUp={stale} />;
		const west = <ImageCropperHandle position="w" onPointerUp={stale} />;
		if (fixture.includes("PublicSharedKeys"))
			return (
				<>
					<div>
						{north}
						{west}
					</div>
					<div>
						{south}
						<ImageCropperHandle position="e" />
					</div>
				</>
			);
		const control = changed ? (
			<Attach adjust={bubble} compose={false}>
				<ImageCropperHandle position="n" />
			</Attach>
		) : (
			north
		);
		return (
			<>
				{fixture.includes("NestedFragment") ? <Fragment key="parent">{control}</Fragment> : <div>{control}</div>}
				{fixture.includes("NestedGroup") ? (
					<div>
						{south}
						{west}
					</div>
				) : (
					south
				)}
			</>
		);
	}
	if (fixture.includes("PublicCluster")) {
		const top = <ImageCropperHandle key="n" position="n" />;
		const side = <ImageCropperHandle key="w" position="w" onPointerUp={stale} />;
		const bottom = <ImageCropperHandle position="s" onPointerUp={stale} />;
		const adjust = changed ? bubble : stale;
		if (fixture.includes("ClusterFixed") || fixture.includes("ClusterClone")) {
			const north = fixture.includes("ClusterFixed") ? (
				<North onPointerUp={adjust} />
			) : changed ? (
				<Attach adjust={bubble} compose={false}>
					{top}
				</Attach>
			) : (
				<ImageCropperHandle position="n" onPointerUp={stale} />
			);
			return (
				<>
					{north}
					<div>
						{bottom}
						{side}
					</div>
				</>
			);
		}
		if (fixture.includes("ClusterLayout"))
			return (
				<>
					{bottom}
					<Shared adjust={adjust}>
						{top}
						{side}
					</Shared>
				</>
			);
		const grouped = fixture.includes("ClusterUpdate") || fixture.includes("ClusterInsert") === changed;
		return grouped ? (
			<>
				{bottom}
				<div key="parent" onPointerUp={handler}>
					{top}
					{side}
				</div>
			</>
		) : (
			<>
				{bottom}
				<ImageCropperHandle position="n" onPointerUp={handler} />
				{side}
			</>
		);
	}
	if (fixture.includes("PublicStatic"))
		return (
			<>
				{part()}
				<div>
					<Edge position="s" onPointerUp={stale} />
					{fixture.includes("Icon") ? <Icon /> : <Edge position="w" onPointerUp={stale} />}
				</div>
			</>
		);
	if (fixture.includes("PublicSplit") || fixture.includes("PublicJoin")) {
		const separate = fixture.includes("PublicSplit") === changed;
		const keyed = fixture.includes("Keyed");
		const north = <Edge key={keyed ? "n" : undefined} position="n" onPointerUp={handler} />;
		const south = <Edge key={keyed ? "s" : undefined} position="s" onPointerUp={stale} />;
		const west = <Edge key={keyed ? "w" : undefined} position="w" onPointerUp={stale} />;
		return separate ? (
			<>
				<aside>
					{south}
					{west}
				</aside>
				{north}
			</>
		) : (
			<>
				{north}
				{south}
				{west}
			</>
		);
	}
	if (attach || detach) {
		const element = wrapped ? (
			<Attach adjust={changed ? bubble : stale} compose={compose}>
				{part()}
			</Attach>
		) : (
			part()
		);
		if (fixture.includes("Adjacent")) {
			const pair = (
				<>
					{element}
					{fixture.includes("AdjacentSelection") ? (
						<ImageCropperSelection onPointerUp={stale} />
					) : fixture.includes("AdjacentIcon") ? (
						<Icon />
					) : (
						<ImageCropperHandle position="s" onPointerUp={stale} />
					)}
				</>
			);
			return detach ? <Layout>{pair}</Layout> : pair;
		}
		return detach ? <Layout>{element}</Layout> : element;
	}
	if (fixture.includes("MultipleNested")) {
		const controls = (
			<>
				{part()}
				<ImageCropperHandle position="s" onPointerUp={stale} />
			</>
		);
		const nested = fixture.includes("Drop") ? !changed : changed;
		return nested ? (
			<aside>
				{controls}
				{fixture.includes("Icon") ? <Icon /> : null}
			</aside>
		) : (
			controls
		);
	}
	const group = (
		<div>
			{fixture.includes("Depth") && changed ? <aside>{part()}</aside> : part()}
			{fixture.includes("PublicIcon") ? (
				<Icon />
			) : fixture.includes("MultipleGroup") ? (
				<ImageCropperHandle position="s" />
			) : null}
		</div>
	);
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
