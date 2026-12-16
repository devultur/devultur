import {
	type Context,
	cloneElement,
	createContext,
	isValidElement,
	type PointerEventHandler,
	type ReactElement,
	type ReactNode,
	useContext,
	useLayoutEffect,
	useMemo,
	useRef,
} from "react";
import { imageCropper } from "@ui-sdk/core/image-cropper";
import {
	ImageCropperSelection,
	type ImageCropperState,
	ImageCropperViewport,
	ImageCropperHandle as SdkHandle,
} from "@ui-sdk/react/image-cropper";
import { type PartAttributes, PartAttributesProvider, type RenderProp, renderElement } from "@ui-sdk/react/primitive";
import { ImageCropperHandle } from "./crop-handle";

type PartRender = Exclude<RenderProp<ImageCropperState>, ReactElement>;
export const handlePositions = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
type ReleaseProps = {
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
	if (current.type === ScopedPart) return current;
	if (isCustom(current) && (previous.render != null || updated.render != null)) return current;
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

// A wrapper can install its own theme after the outer scope, bypassing the
// usual SDK renderer. Track which wrappers have a mounted render boundary.
const SlotOwner = /* @__PURE__ */ createContext<{ mounted: number } | null>(null);

// Keep the committed result while the SDK renders the next view with its own
// merged props and children. Each render function only receives its own inputs.
function RenderedPart({ retained, output }: { retained: boolean; output: ReactNode }) {
	const committed = useRef(output);
	const owner = useContext(SlotOwner);
	useLayoutEffect(() => {
		if (!owner) return;
		owner.mounted++;
		return () => {
			owner.mounted--;
		};
	}, [owner]);
	useLayoutEffect(() => {
		if (!retained) committed.current = output;
	}, [output, retained]);
	return retained ? releaseTree(committed.current, output, true) : output;
}

// Always use the same React boundary. Switching to a render function that
// returns the same div must leave focus, pointer capture and refs intact.
function partRenderer(render: ReleaseProps["render"], retained: boolean): PartRender {
	return (props, state) => {
		const output = renderElement(
			"div",
			props,
			typeof render === "function" || isValidElement(render) ? render : undefined,
			state,
		);
		return <RenderedPart retained={retained} output={guardRender(output, retained)} />;
	};
}

type Part = ReactElement<ReleaseProps>;
function isCustom(node: Part) {
	const type = node.type as unknown;
	return (
		typeof type === "function" || (type !== null && typeof type === "object" && ("render" in type || "type" in type))
	);
}

// UI SDK beta.25 exposes the provider but no consumer. Its provider factory
// returns the context element for this primitive. Keep any surrounding theme
// intact, including a provider between the root and a custom control.
type CropAttributes = PartAttributes<typeof imageCropper>;
function cropAttributes() {
	const provider = PartAttributesProvider({ primitive: imageCropper, attributes: (_, props) => props });
	return provider.type as Context<CropAttributes | null>;
}
const Attributes = /* @__PURE__ */ cropAttributes();

// Decorate each part after its wrapper and theme have resolved their defaults.
// A viewport and its handles each retain their own committed output.
const guarded = /* @__PURE__ */ Symbol("crop release");
function ReleaseScope({ retained, children }: { retained: boolean; children: ReactNode }) {
	const inherited = useContext(Attributes);
	const attributes = useMemo<CropAttributes>(() => {
		if (inherited && guarded in inherited) return inherited;
		const resolve: CropAttributes = (slot, props) => {
			const given = inherited?.(slot, props) ?? props;
			if (slot !== "handle" && slot !== "viewport" && slot !== "selection") return given;
			// Match the SDK's own-property merge. An omitted renderer inherits the
			// caller's, while an explicit undefined restores the standard element.
			const render = { render: props.render, ...given }.render as RenderProp<ImageCropperState> | undefined;
			return { ...given, render: partRenderer(render, retained) };
		};
		return Object.assign(resolve, { [guarded]: true });
	}, [inherited, retained]);
	return <Attributes.Provider value={attributes}>{children}</Attributes.Provider>;
}

// Layout functions can also return elements outside the SDK. Keep their
// callable identity stable when a layout mounts a component as its frame.
function observeRender(render: ReleaseProps["render"]) {
	if (typeof render !== "function" || render.prototype?.isReactComponent) return;
	const record: { output?: ReactElement<Record<string, unknown>> } = {};
	const apply: PartRender = (...args) => {
		const output = render(...args);
		if (isValidElement<Record<string, unknown>>(output)) record.output = output;
		return output;
	};
	return { apply, record };
}
type SavedPart = { part: Part; output?: ReactElement<Record<string, unknown>> };

function hasWrapperCallback(props: ReleaseProps) {
	if (props.onPointerUp) return false;
	return Object.entries(props).some(([name, value]) => {
		if (!/^on[A-Z]/.test(name) || typeof value !== "function" || name.endsWith("Capture")) return false;
		// React spells dblclick as onDoubleClick and appends Capture to event props.
		const native = name === "onDoubleClick" ? "ondblclick" : name.toLowerCase();
		return !(native in document);
	});
}

// A theme inside an application component may bypass the SDK render boundary.
// Keep JSX identity through the last preview while taking the current handlers.
function unscopedRender(held: SavedPart, part: Part) {
	const before = held.part.props.render;
	const next = part.props.render;
	// Keep the default host until pointerup reaches both the control and its ancestors.
	if (before == null && next != null) return cloneElement(part, { render: before });
	if (before === next || (!isValidElement(before) && !held.output?.props?.["data-slot"])) return;
	if (isValidElement(before) && isValidElement(next)) {
		return cloneElement(part, { render: releaseTree(before, next, true) });
	}

	const template = held.output ?? before;
	if (!isValidElement<ReleaseProps>(template)) return;
	// Give the wrapper its default back when it owns the release handler.
	// A wrapper may expose its own callback prop instead of onPointerUp.
	if (
		next == null &&
		isValidElement<ReleaseProps>(before) &&
		(before.props.onPointerUp || hasWrapperCallback(part.props))
	)
		return part;
	const apply: PartRender = (props, state) => {
		const original = held.output ?? renderElement("div", props, template, state);
		const updated = renderElement(
			"div",
			props,
			typeof next === "function" || isValidElement(next) ? next : undefined,
			state,
		);
		// A wrapper may consume onPointerUp itself to build its default renderer.
		if (next == null && !updated.props.onPointerUp) {
			return releaseTree(
				original,
				cloneElement(updated, { onPointerUp: part.props.onPointerUp }),
				true,
			) as ReactElement;
		}
		return releaseTree(original, updated, true) as ReactElement;
	};
	return cloneElement(part, { render: apply });
}
type ForwardProps = ReleaseProps & { cropPart: Part; retainCropHost: boolean };
function ForwardedPart({ cropPart, retainCropHost: retained, ...props }: ForwardProps) {
	const owner = useMemo(() => ({ mounted: 0 }), []);
	const incoming = cloneElement(cropPart, props);
	const render = incoming.props.render;
	const observed = useMemo(() => observeRender(render), [render]);
	const committed = useRef<SavedPart>({ part: incoming });
	useLayoutEffect(() => {
		if (!retained) committed.current = { part: incoming, ...observed?.record };
	}, [incoming, observed, retained]);
	const held = committed.current;
	const children = retained ? releaseTree(held.part.props.children, incoming.props.children) : incoming.props.children;
	const part = children === incoming.props.children ? incoming : clonePart(incoming, { children });
	function child() {
		if (retained && held.part.type !== part.type) return releaseTree(held.part, part, true);
		if (retained && owner.mounted === 0) {
			const pinned = unscopedRender(held, part);
			if (pinned) return pinned;
		}
		const previous =
			held.output && (!held.output.props?.["data-slot"] || owner.mounted === 0) ? held.output : undefined;
		if (retained && previous && typeof render === "function" && held.part.props.render !== render) {
			const apply: PartRender = (...args) => releaseTree(previous, render(...args), true) as ReactElement;
			return cloneElement(part, { render: apply });
		}
		return observed ? cloneElement(part, { render: observed.apply }) : part;
	}
	return <SlotOwner.Provider value={owner}>{child()}</SlotOwner.Provider>;
}

// A theme may supply a new provider between a viewport and its controls.
// Reuse a protected scope and compose any closer provider with it.
function ScopedPart(props: ForwardProps) {
	const { cropPart, retainCropHost, ...overrides } = props;
	// The SDK must get fresh children before it resolves a part's render.
	const child = isGesturePart(cropPart) ? cloneElement(cropPart, overrides) : <ForwardedPart {...props} />;
	return <ReleaseScope retained={retainCropHost}>{child}</ReleaseScope>;
}
function guardRender(node: ReactNode, retained: boolean, exposed = false): ReactNode {
	if (Array.isArray(node)) {
		const children = node.map((child) => guardRender(child, retained, exposed));
		return children.every((child, index) => child === node[index]) ? node : children;
	}
	if (!isValidElement<ReleaseProps>(node) || node.type === ScopedPart) return node;
	const { children } = node.props;
	// User layouts can select and clone direct children by their component type.
	if (exposed && isCustom(node)) return node;
	const nested = isGesturePart(node)
		? children
		: guardRender(children, retained, isCustom(node) && node.type !== PartAttributesProvider);
	const part = nested === children ? node : clonePart(node, { children: nested });
	if (isCustom(node))
		return <ScopedPart key={node.key ?? undefined} {...part.props} cropPart={part} retainCropHost={retained} />;
	return part;
}
export function releaseView(held: ReactElement | undefined, root: ReactElement | null) {
	const view = held ? releaseTree(held, root) : root;
	return <ReleaseScope retained={!!held}>{guardRender(view, !!held)}</ReleaseScope>;
}
