import {
	type ComponentType,
	cloneElement,
	createContext,
	createElement,
	type ForwardRefRenderFunction,
	forwardRef,
	isValidElement,
	memo,
	type ReactElement,
	type ReactNode,
	Suspense,
	use,
	useContext,
	useLayoutEffect,
	useMemo,
	useRef,
} from "react";
import { PartAttributesProvider } from "@ui-sdk/react/primitive";
import {
	type Delivery,
	needsLayout,
	type Part,
	type ReleaseProps,
	renderedSlot,
	replacementPath,
	wrappedSlot,
} from "./crop-release-slot";
export const handlePositions = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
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
	if (isRenderSlot) {
		const wrapped = wrappedSlot(held, current, ScopedPart, releaseTree);
		if (wrapped !== undefined) return wrapped;
	}
	if (Array.isArray(held)) return releaseChildren(held, Array.isArray(current) ? current : [current]);
	if (Array.isArray(current)) return releaseChildren([held], current)[0];
	if (!isValidElement<ReleaseProps>(held) || !isValidElement<ReleaseProps>(current)) return held;

	// Only native parents have already wrapped their children. When the parent
	// changes kind, keep the mounted representation of the same child.
	if (held.type === ScopedPart && held.props.part?.type === current.type) return cloneElement(held, { part: current });
	if (current.type === ScopedPart && current.props.part?.type === held.type) return current.props.part;
	// A slot still represents the same control even when its host tag or key changes.
	if (!isRenderSlot && (held.type !== current.type || held.key !== current.key)) return held;
	// A host can change between an intrinsic element and a forwarding
	// component. Keep its mounted type but compare the public event props.
	const mounted = held.type === ScopedPart && held.props.part ? held.props.part : held;
	const incoming = current.type === ScopedPart && current.props.part ? current.props.part : current;
	if (mounted !== held && incoming !== current && mounted.type === incoming.type) {
		return held.key === current.key ? current : cloneElement(held, { part: incoming });
	}
	const previous = mounted.props;
	const updated = incoming.props;
	if (typeof updated.children === "function") return current;
	const children = releaseTree(previous.children, updated.children);
	if (current.type !== ScopedPart && typeof current.type !== "string" && current.type === held.type) {
		const keyed = held.key === current.key ? current : cloneElement(current, { key: held.key });
		return children === updated.children ? keyed : clonePart(keyed, { children });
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

const Releasing = /* @__PURE__ */ createContext<Promise<void> | undefined>(undefined);

// A different render component can add, combine or remove handlers inside
// its own render. Resolve those handlers through React without mounting a
// second DOM target or moving the event away from its original path.

const Retired = /* @__PURE__ */ createContext<Part | null>(null);
const Deliver = /* @__PURE__ */ createContext<Delivery | null>(null);
const Resolve = /* @__PURE__ */ createContext<Delivery | null>(null);

function handlerChange(before: ReactNode, after: ReactNode): Delivery | undefined {
	const oldSlot = renderedSlot(before, ScopedPart);
	const newSlot = renderedSlot(after, ScopedPart);
	if (!oldSlot || !newSlot || oldSlot.name !== newSlot.name) return;
	const held = oldSlot.host;
	const current = newSlot.host;
	const previous = held.type === ScopedPart ? held.props.part : held;
	const incoming = current.type === ScopedPart ? current.props.part : current;
	if (!previous || !incoming) return;
	if (needsLayout(oldSlot, newSlot)) return { props: incoming.props, replacement: [] };
	if (previous.type === incoming.type) return;
	if (held.type !== ScopedPart && current.type !== ScopedPart) return;
	if (!previous.props["data-slot"] || previous.props["data-slot"] !== incoming.props["data-slot"]) return;
	return { props: incoming.props };
}

// The candidate tree only supplies handlers. The boundary waits for the
// original pointer dispatch, so no probe runs mount effects or attaches refs.
// The live tree keeps its target, while its descendants still reconcile.
function UntilReleased({ done }: { done: Promise<void> }) {
	use(done);
	return null;
}

function withHandlers(node: ReactNode, delivery: Delivery, resolve: boolean): ReactNode {
	if (Array.isArray(node)) return node.map((child) => withHandlers(child, delivery, resolve));
	if (!isValidElement<ReleaseProps>(node)) return node;
	if (node.type === ScopedPart) return resolve ? node : cloneElement(node, { delivery });
	// A wrapper can be ordinary HTML, a fragment, or a context provider.
	// Stop at the matching slot so descendants resolve their own handlers.
	if (typeof node.type !== "string" || node.props["data-slot"] !== delivery.props["data-slot"]) {
		if (typeof node.props.children === "function") return node;
		return clonePart(node, { children: withHandlers(node.props.children, delivery, resolve) });
	}
	if (resolve) {
		delivery.props = node.props;
		return null;
	}
	return clonePart(node, {
		onPointerUpCapture: (event) => delivery.props.onPointerUpCapture?.(event),
		onPointerUp: (event) => delivery.props.onPointerUp?.(event),
	});
}

// Each mounted layout owns its result. A local update can replace a handle
// even when the parent never renders or multiple handles share one renderer.
function LayoutOutput({ value }: { value: ReactNode }) {
	const retained = useContext(Releasing);
	const resolve = useContext(Resolve);
	const parent = useContext(Deliver);
	const removed = useContext(Retired);
	// A retired wrapper may clone its child or synthesize a listener. Only
	// its incoming child remains eligible to supply release handlers.
	const output = guardRender(removed ? removed.props.children : value);
	const committed = useRef(output);
	useLayoutEffect(() => {
		if (!retained) committed.current = output;
	}, [output, retained]);
	if (resolve?.replacement) resolve.replacement = renderedSlot(output, ScopedPart)?.wrappers ?? [];
	if (resolve) return withHandlers(output, resolve, true);
	const change = retained && !parent ? handlerChange(committed.current, output) : undefined;
	const delivery = parent ?? change;
	const target = view();
	const live = delivery?.replacement && removed ? replacementPath(target, delivery, ScopedPart) : target;
	function view() {
		return retained ? releaseTree(committed.current, output, true) : output;
	}
	const replacement = change && (change.replacement || renderedSlot(output, ScopedPart)?.host.type === ScopedPart);
	return (
		<>
			{delivery ? withHandlers(live, delivery, false) : live}
			{replacement && retained && (
				<Suspense fallback={null}>
					<Resolve.Provider value={change}>
						{output}
						<UntilReleased done={retained} />
					</Resolve.Provider>
				</Suspense>
			)}
		</>
	);
}

function isCustom(node: Part) {
	const type = node.type as unknown;
	return (
		typeof type === "function" ||
		(type !== null && typeof type === "object" && ("render" in type || "type" in type || isLazy(type)))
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

function isLazy(type: object) {
	return "$$typeof" in type && type.$$typeof === Symbol.for("react.lazy");
}

function observeComponent(type: Part["type"]): Part["type"] {
	if (typeof type === "function" && !type.prototype?.isReactComponent) {
		return observedRender(type as React.FunctionComponent<ReleaseProps>);
	}
	if (typeof type === "function") {
		const Layout = type as React.ComponentClass<ReleaseProps>;
		return class extends Layout {
			constructor(props: ReleaseProps, context?: unknown) {
				super(props, context);
				this.render = observedRender(this.render);
			}
		};
	}
	if (typeof type !== "object" || type === null) return type;
	if (isLazy(type)) {
		// Keep React in charge of suspending, retrying and propagating errors.
		const deferred = type as { _init: (payload: unknown) => Part["type"]; _payload: unknown };
		function Resolved(props: ReleaseProps) {
			const resolved = deferred._init(deferred._payload);
			const Layout = useMemo(() => observeComponent(resolved), [resolved]);
			return createElement(Layout, props);
		}
		return Resolved;
	}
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
function ScopedPart({ part, delivery, retired }: { part: Part; delivery?: Delivery; retired?: boolean }) {
	const Component = useMemo(() => observeComponent(part.type), [part.type]);
	const element = useMemo(() => {
		return Component === part.type ? part : createElement(Component, part.props);
	}, [Component, part]);
	return (
		<Retired.Provider value={retired ? part : null}>
			<Deliver.Provider value={delivery ?? null}>{element}</Deliver.Provider>
		</Retired.Provider>
	);
}
const consumers = new WeakMap<Part, Part>();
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
	if (
		typeof children === "function" &&
		(node.type as { $$typeof?: symbol }).$$typeof === Symbol.for("react.consumer")
	) {
		const saved = consumers.get(node);
		if (saved) return saved;
		const consumer = clonePart(node, { children: observedRender(children) });
		consumers.set(node, consumer);
		return consumer;
	}
	const nested = guardRender(children);
	return nested === children ? node : clonePart(node, { children: nested });
}
// The SDK places the root host under a React context provider. Preserve
// that provider and reconcile the host itself as one render slot.
function rootOutput(node: ReactNode): ReactNode {
	if (
		isValidElement<ReleaseProps>(node) &&
		(node.type as { $$typeof?: symbol }).$$typeof === Symbol.for("react.context")
	) {
		return clonePart(node, { children: rootOutput(node.props.children) });
	}
	return <LayoutOutput value={node} />;
}
// Root renderers need the same host retention and live child handlers as nested slots.
export function releaseView(done: Promise<void> | undefined, root: ReactElement | null) {
	return <Releasing.Provider value={done}>{rootOutput(root)}</Releasing.Provider>;
}
