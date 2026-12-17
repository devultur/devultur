import {
	type ComponentProps,
	cloneElement,
	forwardRef,
	memo,
	type PointerEventHandler,
	type ReactElement,
} from "react";
import type { ImageCropperProps } from "@devultur/react";
import { ImageCropperHandle as DevulturHandle } from "@devultur/react/image-cropper";
import {
	ImageCropperHandle,
	ImageCropperImage,
	ImageCropperSelection,
	ImageCropperViewport,
} from "@ui-sdk/react/image-cropper";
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

type Action = PointerEventHandler<HTMLElement>;
type EdgeProps = ComponentProps<typeof ImageCropperHandle>;
function Fixed(props: EdgeProps) {
	return <ImageCropperHandle {...props} position="n" />;
}
const Forward = forwardRef<HTMLDivElement, EdgeProps>((props, ref) => <ImageCropperHandle {...props} ref={ref} />);
function Layout({ children }: { children: ReactElement }) {
	return <aside>{children}</aside>;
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
	if (attach || detach) {
		const element = wrapped ? (
			<Attach adjust={changed ? bubble : stale} compose={compose}>
				{part()}
			</Attach>
		) : (
			part()
		);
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
