import {
	type ComponentType,
	createElement,
	type ForwardRefRenderFunction,
	forwardRef,
	memo,
	type ReactNode,
	useMemo,
} from "react";
import type { Part, ReleaseProps } from "./crop-release-slot";

export function observeLayouts(LayoutOutput: ComponentType<{ value: ReactNode }>) {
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

	return { observeComponent, observedRender };
}

export function isCustom(node: Part) {
	const type = node.type as unknown;
	return (
		typeof type === "function" ||
		(type !== null &&
			typeof type === "object" &&
			("render" in type || "type" in type || ("$$typeof" in type && type.$$typeof === Symbol.for("react.lazy"))))
	);
}
