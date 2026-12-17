import {
	Component,
	type ComponentProps,
	createContext,
	forwardRef,
	lazy,
	memo,
	type PointerEventHandler,
	type ReactElement,
	type ReactNode,
	Suspense,
	useMemo,
	useState,
} from "react";
import { imageCropper } from "@ui-sdk/core/image-cropper";
import {
	ImageCropperHandle as Handle,
	ImageCropperImage,
	ImageCropperSelection,
	ImageCropperViewport,
} from "@ui-sdk/react/image-cropper";
import { PartAttributesProvider } from "@ui-sdk/react/primitive";
import type { OwnerFixture } from "../fixtures";
import { HostChange } from "./crop-host";
import { photo } from "./cropper";

type Action = PointerEventHandler<HTMLElement>;
type HandleProps = ComponentProps<typeof Handle>;
function Theme({ children }: { children: ReactNode }) {
	return (
		<PartAttributesProvider primitive={imageCropper} attributes={(slot, props) => ({ ...props, "data-theme": slot })}>
			{children}
		</PartAttributesProvider>
	);
}
function Local(props: HandleProps) {
	return (
		<Theme>
			<Handle {...props} />
		</Theme>
	);
}
const MemoLocal = memo(Local);
const RefLocal = forwardRef<HTMLDivElement, HandleProps>((props, ref) => (
	<Theme>
		<Handle {...props} ref={ref} />
	</Theme>
));
function WithDefault({
	adjust,
	render = <section onPointerUp={adjust} />,
	...props
}: HandleProps & { adjust: Action }) {
	return <Local {...props} render={render} />;
}
function Tracked({ onTrack, ...props }: HandleProps & { onTrack: () => void }) {
	return <Local {...props} onFocus={onTrack} />;
}
function OnlyHandle({ children }: { children: ReactElement }) {
	return children.type === Handle ? children : null;
}
function Box(props: ComponentProps<"div">) {
	return <div {...props} />;
}
function Panel(props: ComponentProps<"section">) {
	return <section {...props} />;
}
class ClassLayout extends Component<{ changed: boolean }> {
	render() {
		return <Local position="n" render={this.props.changed ? <section /> : <div />} />;
	}
}
const LazyLayout = lazy(async () => ({ default: ClassLayout }));
const LazyFilter = lazy(async () => ({ default: OnlyHandle }));
const EdgeContext = createContext("top");
type AdjustProps = ComponentProps<"div"> & { adjust: Action };
function AdjustedEdge({ adjust, onPointerUp, ...props }: AdjustProps) {
	return (
		<div
			{...props}
			onPointerUp={(event) => {
				adjust(event);
				onPointerUp?.(event);
			}}
		/>
	);
}
function DefaultEdge({ adjust, onPointerUp = adjust, ...props }: AdjustProps) {
	return <div {...props} onPointerUp={onPointerUp} />;
}
function Measurement({ read }: { read: (value: DOMRect) => void }) {
	return (
		<span
			ref={(element) => {
				if (element) read(element.getBoundingClientRect());
			}}
		/>
	);
}
function MeasureOnce() {
	const [count, setCount] = useState(0);
	const measurement = useMemo(() => <Measurement read={() => setCount((previous) => Math.min(previous + 1, 4))} />, []);
	return <div data-measurements={count}>{measurement}</div>;
}

export function parentAdjusts(fixture: OwnerFixture) {
	return [
		"cropThemeResolvedClass",
		"cropThemeResolvedLazy",
		"cropThemeResolvedLazyFilter",
		"cropThemeResolvedFromDefault",
		"cropThemeResolvedStable",
		"cropThemeResolvedTrack",
		"cropThemeResolvedRetire",
		"cropThemeResolvedRemoved",
		"cropThemeResolvedNested",
		"cropThemeResolvedViewport",
		"cropThemeResolvedSelection",
	].includes(fixture);
}
export function ResolvedControls({
	fixture,
	row,
	stale,
	bubble,
}: {
	fixture: OwnerFixture;
	row: number;
	stale: Action;
	bubble: Action;
}) {
	const [pending, setPending] = useState(false);
	const changed = row === 44 || (pending && row === 39);
	const override = changed ? undefined : <section />;
	const edge = <Handle position="n" />;
	function control() {
		if (fixture.startsWith("cropThemeResolvedHost"))
			return (
				<Theme>
					<HostChange fixture={fixture} changed={changed || row === 45} bubble={bubble} stale={stale} />
				</Theme>
			);
		switch (fixture) {
			case "cropThemeResolvedClass":
				return <ClassLayout changed={changed} />;
			case "cropThemeResolvedLazy":
				return (
					<Suspense fallback={null}>
						<LazyLayout changed={changed} />
					</Suspense>
				);
			case "cropThemeResolvedLazyFilter":
				return (
					<Theme>
						<Suspense fallback={null}>
							<LazyFilter>
								<Handle position="n" render={override} />
							</LazyFilter>
						</Suspense>
					</Theme>
				);
			case "cropThemeResolvedKey":
				return (
					<Local position="n" render={<Box key={changed ? "new" : "old"} onPointerUp={changed ? bubble : stale} />} />
				);
			case "cropThemeResolvedConsumer":
				return (
					<EdgeContext.Consumer>
						{() => <Local position="n" onPointerUp={changed ? bubble : stale} />}
					</EdgeContext.Consumer>
				);
			case "cropThemeResolvedToDefault":
				return <Local position="n" render={changed ? <DefaultEdge adjust={bubble} /> : <div />} />;
			case "cropThemeResolvedFromDefault":
				return <Local position="n" render={changed ? <div /> : <DefaultEdge adjust={stale} />} />;
			case "cropThemeResolvedComposed":
				return (
					<Local position="n" render={changed ? <AdjustedEdge adjust={bubble} /> : <DefaultEdge adjust={stale} />} />
				);
			case "cropThemeResolvedStable":
				return (
					<Theme>
						<MeasureOnce />
						{edge}
					</Theme>
				);
			case "cropThemeResolvedToComponent":
				return (
					<Local
						position="n"
						render={(props) =>
							changed ? <Panel {...props} onPointerUp={bubble} /> : <div {...props} onPointerUp={stale} />
						}
					/>
				);
			case "cropThemeResolvedToNative":
				return (
					<Local
						position="n"
						render={(props) =>
							changed ? <section {...props} onPointerUp={bubble} /> : <Box {...props} onPointerUp={stale} />
						}
					/>
				);
			case "cropThemeResolvedRemoved":
				return (
					<Local
						position="n"
						render={(props) => (changed ? <Panel {...props} /> : <Box {...props} onPointerUp={stale} />)}
					/>
				);
			case "cropThemeResolvedJsx":
				return <Local position="n" render={changed ? <div onPointerUp={bubble} /> : undefined} />;
			case "cropThemeResolvedFunction":
				return (
					<Local position="n" render={changed ? (props) => <section {...props} onPointerUp={bubble} /> : undefined} />
				);
			case "cropThemeResolvedDefault":
				return (
					<WithDefault
						position="n"
						adjust={bubble}
						render={changed ? undefined : (props) => <section {...props} onPointerUp={stale} />}
					/>
				);
			case "cropThemeResolvedAdjust":
				return <WithDefault position="n" adjust={bubble} render={override} />;
			case "cropThemeResolvedTrack":
				return <Tracked position="n" onTrack={() => {}} render={override} />;
			case "cropThemeResolvedRetire":
				return <Local position="n" render={changed ? undefined : <section onPointerUp={stale} />} />;
			case "cropThemeResolvedNested":
				return (
					<Theme>
						<OnlyHandle>
							<Handle position="n" render={override} />
						</OnlyHandle>
					</Theme>
				);
			case "cropThemeResolvedSelection":
				return (
					<Theme>
						<ImageCropperSelection render={override}>{edge}</ImageCropperSelection>
					</Theme>
				);
			case "cropThemeResolvedMemo":
				return <MemoLocal position="n" render={changed ? <section onPointerUp={bubble} /> : undefined} />;
			case "cropThemeResolvedRef":
				return <RefLocal position="n" render={changed ? <section onPointerUp={bubble} /> : undefined} />;
			case "cropThemeResolvedLive":
				return (
					<PartAttributesProvider
						primitive={imageCropper}
						attributes={(slot, props) => ({ ...props, "data-theme": slot, onPointerUp: changed ? bubble : stale })}
					>
						{edge}
					</PartAttributesProvider>
				);
		}
	}
	const photo = <ImageCropperImage alt="Photo" />;
	return (
		<div onPointerDownCapture={(event) => setPending(event.clientX === 502)}>
			{fixture === "cropThemeResolvedHostViewport" || fixture.includes("ScopeViewport") ? (
				control()
			) : fixture === "cropThemeResolvedViewport" ? (
				<Theme>
					<ImageCropperViewport render={override}>
						{photo}
						{edge}
					</ImageCropperViewport>
				</Theme>
			) : (
				<ImageCropperViewport>
					{photo}
					{control()}
				</ImageCropperViewport>
			)}
		</div>
	);
}

export function markedPhoto() {
	const canvas = photo(1000, 600);
	const context = canvas.getContext("2d")!;
	// The first pixel at x=100 distinguishes capture, bubble and keyboard
	// selections without changing the red/blue boundary used to check x.
	for (const [row, color] of [
		[30, "#f0f"],
		[70, "#fff"],
		[64, "#e0f"],
		[77, "#f80"],
		[44, "#0f0"],
		[45, "#ff0"],
		[58, "#0ff"],
	] as const) {
		context.fillStyle = color;
		context.fillRect(100, row, 1, 1);
	}
	return canvas.toDataURL();
}
