import {
	cloneElement,
	isValidElement,
	type PointerEventHandler,
	type ReactElement,
	type ReactNode,
	useLayoutEffect,
	useRef,
} from "react";
import {
	ImageCropperSelection,
	type ImageCropperState,
	ImageCropperViewport,
	ImageCropperHandle as SdkHandle,
} from "@ui-sdk/react/image-cropper";
import { type RenderProp, renderElement } from "@ui-sdk/react/primitive";
import { ImageCropperHandle } from "./crop-handle";

type PartRender = Exclude<RenderProp<ImageCropperState>, ReactElement>;
export const handlePositions = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
type ReleaseProps = {
	position?: string;
	children?: ReactNode;
	render?: ReactNode | PartRender;
	onPointerUp?: PointerEventHandler;
	onPointerUpCapture?: PointerEventHandler;
};

// Match keyed siblings by identity even if a parent moves them during capture.
// The actual order stays fixed until the release has finished propagating.
function releaseChildren(held: ReactNode[], current: ReactNode[]) {
	const keyed = new Map<string, ReactElement>();
	for (const child of current) if (isValidElement(child) && child.key !== null) keyed.set(child.key, child);
	const next = held.map((child, index) => {
		const match = isValidElement(child) && child.key !== null ? keyed.get(child.key) : undefined;
		return releaseTree(child, match ?? current[index]);
	});
	return next.every((child, index) => child === held[index]) ? held : next;
}

// Keep the target and its ancestors mounted, but let React dispatch to the
// current handlers on matching parts, including a part's custom render element.
function releaseTree(held: ReactNode, current: ReactNode, isRenderSlot = false): ReactNode {
	if (held === current) return held;
	if (Array.isArray(held)) return releaseChildren(held, Array.isArray(current) ? current : [current]);
	if (Array.isArray(current)) return releaseChildren([held], current)[0];
	if (!isValidElement<ReleaseProps>(held) || !isValidElement<ReleaseProps>(current)) return held;
	// A slot still represents the same control even when its host tag or key changes.
	if (!isRenderSlot && (held.type !== current.type || held.key !== current.key)) return held;
	const previous = held.props;
	const updated = current.props;
	// Keep the SDK in charge of merging attributes, events and children.
	// The render boundary protects the result, so the part itself can update.
	if (isGesturePart(current)) return current;
	if (forwarded.has(held) || (isHandleWrapper(current) && (previous.render != null || updated.render != null)))
		return releaseHandle(held, current);
	const changes: ReleaseProps = {};
	for (const key of ["onPointerUp", "onPointerUpCapture"] as const) {
		if (previous[key] !== updated[key]) changes[key] = updated[key];
	}
	for (const key of ["children", "render"] as const) {
		const before = previous[key];
		const after = updated[key];
		if (before === after) continue;
		if (typeof before === "function" || typeof after === "function") continue;
		const child = releaseTree(before, after, key === "render");
		if (child !== before) changes[key] = child;
	}
	return Object.keys(changes).length ? clonePart(held, changes) : held;
}

function clonePart(part: ReactElement<ReleaseProps>, changes: ReleaseProps) {
	const children = changes.children;
	if (Array.isArray(children) && children.length > 1) return cloneElement(part, changes, ...children);
	return cloneElement(part, changes);
}

function isGesturePart(node: ReactElement) {
	let type: unknown = node.type;
	// React.memo keeps the wrapped component on its type field.
	while (
		type &&
		typeof type === "object" &&
		"$$typeof" in type &&
		type.$$typeof === Symbol.for("react.memo") &&
		"type" in type
	) {
		type = type.type;
	}
	return (
		type === SdkHandle || type === ImageCropperHandle || type === ImageCropperViewport || type === ImageCropperSelection
	);
}

// Keep the committed result while the SDK renders the next view with its own
// merged props and children. Each render function only receives its own inputs.
function RenderedPart({ retained, output }: { retained: boolean; output: ReactNode }) {
	const committed = useRef(output);
	useLayoutEffect(() => {
		if (!retained) committed.current = output;
	}, [output, retained]);
	return retained ? releaseTree(committed.current, output, true) : output;
}

// Always use the same React boundary. Switching to a render function that
// returns the same div must leave focus, pointer capture and refs intact.
function partRenderer(render: ReleaseProps["render"], retained: boolean): PartRender {
	return (props, state) => {
		const output =
			typeof render === "function"
				? render(props, state)
				: renderElement("div", props, isValidElement(render) ? render : undefined, state);
		// The renderer can create gesture parts that were never in props.children.
		return <RenderedPart retained={retained} output={guardRender(output, retained)} />;
	};
}

const defaultPart = /* @__PURE__ */ partRenderer(undefined, false);
const heldPart = /* @__PURE__ */ partRenderer(undefined, true);

// Let the wrapper supply its default if there is no renderer. For explicit
// renders keep the old host through dispatch, even when a function replaces
// JSX. Never invoke a previous render function with the new control's props.
function releaseHandle(held: ReactElement<ReleaseProps>, current: ReactElement<ReleaseProps>) {
	const render = current.props.render;
	if (render == null) return current;
	const previous = held.props.render;
	if (isValidElement(previous) && isValidElement(render)) {
		return cloneElement(current, { render: releaseTree(previous, render, true) });
	}
	const output = forwarded.get(held);
	if (typeof previous === "function" && !output) return held;
	const apply: PartRender = (props, state) => {
		const before = output ?? renderElement("div", props, isValidElement(previous) ? previous : undefined, state);
		const next =
			typeof render === "function"
				? render(props, state)
				: renderElement("div", props, isValidElement(render) ? render : undefined, state);
		return releaseTree(before, next, true) as ReactElement;
	};
	return cloneElement(current, { render: apply });
}

function isHandleWrapper(node: ReactElement<ReleaseProps>) {
	return typeof node.type !== "string" && handlePositions.some((position) => position === node.props.position);
}

// A wrapper owns its defaults. Record only renders actually invoked by the
// SDK, without adding a component between the forwarding part and its DOM node.
const forwarded = /* @__PURE__ */ new WeakMap<ReactElement, ReactElement>();
function forwardRender(node: ReactElement<ReleaseProps>, render: PartRender) {
	const apply: PartRender = (...args) => {
		const output = render(...args);
		if (args[0]?.["data-slot"] === "image-cropper-handle") forwarded.set(wrapper, output);
		return output;
	};
	const wrapper = cloneElement(node, { render: apply });
	return wrapper;
}

function guardRender(node: ReactNode, retained: boolean): ReactNode {
	if (Array.isArray(node)) {
		const children = node.map((child) => guardRender(child, retained));
		return children.every((child, index) => child === node[index]) ? node : children;
	}
	if (!isValidElement<ReleaseProps>(node)) return node;
	const { children, render } = node.props;
	if (isGesturePart(node)) {
		const guardedRender = render == null ? (retained ? heldPart : defaultPart) : partRenderer(render, retained);
		return cloneElement(node, { render: guardedRender });
	}
	const guarded = guardRender(children, retained);
	const part = guarded === children ? node : clonePart(node, { children: guarded });
	// A wrapper can set its position internally. The SDK slot supplied when it
	// calls the renderer distinguishes that case from a layout render function.
	if (typeof render === "function" && typeof node.type !== "string") return forwardRender(part, render);
	return part;
}

export function releaseView(held: ReactElement | undefined, root: ReactElement | null) {
	const view = held ? releaseTree(held, root) : root;
	return guardRender(view, !!held);
}
