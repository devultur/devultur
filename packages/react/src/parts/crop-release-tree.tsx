import {
	type ComponentType,
	cloneElement,
	createContext,
	createElement,
	type ForwardRefRenderFunction,
	forwardRef,
	isValidElement,
	memo,
	type PointerEventHandler,
	type ReactElement,
	type ReactNode,
	useContext,
	useLayoutEffect,
	useMemo,
	useRef,
} from "react";
import { PartAttributesProvider } from "@ui-sdk/react/primitive";
export const handlePositions = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
type ReleaseProps = {
	part?: Part;
	children?: ReactNode;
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
	// A host can change between an intrinsic element and a forwarding
	// component. Keep its mounted type but compare the public event props.
	const mounted = held.type === ScopedPart && held.props.part ? held.props.part : held;
	const incoming = current.type === ScopedPart && current.props.part ? current.props.part : current;
	if (mounted !== held && incoming !== current && mounted.type === incoming.type) return current;
	const previous = mounted.props;
	const updated = incoming.props;
	const children = releaseTree(previous.children, updated.children);
	if (current.type !== ScopedPart && typeof current.type !== "string" && current.type === held.type) {
		return children === updated.children ? current : clonePart(current, { children });
	}
	const changes: ReleaseProps = {};
	if (children !== previous.children) changes.children = children;
	for (const key of ["onPointerUp", "onPointerUpCapture"] as const) {
		if (previous[key] !== updated[key]) changes[key] = updated[key];
	}
	if (!Object.keys(changes).length) return held;
	const next = clonePart(mounted, changes);
	return mounted === held ? next : cloneElement(held, { part: next });
}

function clonePart(part: ReactElement<ReleaseProps>, changes: ReleaseProps) {
	const children = changes.children;
	if (Array.isArray(children) && children.length > 1) return cloneElement(part, changes, ...children);
	return cloneElement(part, changes);
}

const Releasing = /* @__PURE__ */ createContext(false);

// Each mounted layout owns its result. A local update can replace a handle
// even when the parent never renders or multiple handles share one renderer.
function LayoutOutput({ value }: { value: ReactNode }) {
	const retained = useContext(Releasing);
	const output = guardRender(value);
	const committed = useRef(output);
	useLayoutEffect(() => {
		if (!retained) committed.current = output;
	}, [output, retained]);
	return retained ? releaseTree(committed.current, output, true) : output;
}

type Part = ReactElement<ReleaseProps>;
function isCustom(node: Part) {
	const type = node.type as unknown;
	return (
		typeof type === "function" || (type !== null && typeof type === "object" && ("render" in type || "type" in type))
	);
}

// Keep the consumer's input elements untouched. Wrap the render result at
// the point React invokes this particular layout, after its defaults and
// child filtering. Never modify the shared component or a React dispatcher.
function observedRender<T extends (...args: never[]) => ReactNode | Promise<ReactNode>>(render: T): T {
	return new Proxy(render, {
		apply(component, receiver, args) {
			const output = Reflect.apply(component, receiver, args);
			if (output instanceof Promise) return output;
			return <LayoutOutput value={output} />;
		},
	});
}

function observeComponent(type: Part["type"]): Part["type"] {
	if (typeof type === "function" && !type.prototype?.isReactComponent) {
		return observedRender(type as React.FunctionComponent<ReleaseProps>);
	}
	if (typeof type !== "object" || type === null) return type;
	const wrapper = type as {
		$$typeof?: symbol;
		type: Part["type"];
		compare?: (a: ReleaseProps, b: ReleaseProps) => boolean;
		render: ForwardRefRenderFunction<unknown, ReleaseProps>;
	};
	if (wrapper.$$typeof === Symbol.for("react.memo")) {
		const inner = observeComponent(wrapper.type) as ComponentType<ReleaseProps>;
		return memo(inner, wrapper.compare);
	}
	if (wrapper.$$typeof === Symbol.for("react.forward_ref")) return forwardRef(observedRender(wrapper.render));
	return type;
}
function ScopedPart({ part }: { part: Part }) {
	const Component = useMemo(() => observeComponent(part.type), [part.type]);
	return Component === part.type ? part : createElement(Component, part.props);
}
function guardRender(node: ReactNode): ReactNode {
	if (Array.isArray(node)) {
		const children = node.map((child) => guardRender(child));
		return children.every((child, index) => child === node[index]) ? node : children;
	}
	if (!isValidElement<ReleaseProps>(node) || node.type === ScopedPart) return node;
	if (isCustom(node) && node.type !== PartAttributesProvider) {
		return <ScopedPart key={node.key ?? undefined} part={node} />;
	}
	const { children } = node.props;
	const nested = guardRender(children);
	return nested === children ? node : clonePart(node, { children: nested });
}
export function releaseView(held: ReactElement | undefined, root: ReactElement | null) {
	const current = guardRender(root);
	const view = held ? releaseTree(guardRender(held), current) : current;
	return <Releasing.Provider value={!!held}>{view}</Releasing.Provider>;
}
