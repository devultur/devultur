import { cloneElement, isValidElement, type PointerEventHandler, type ReactElement, type ReactNode } from "react";

export type ReleaseProps = {
	part?: Part;
	delivery?: Delivery;
	"data-slot"?: string;
	children?: ReactNode;
	onPointerUp?: PointerEventHandler;
	onPointerUpCapture?: PointerEventHandler;
};

export type Part = ReactElement<ReleaseProps>;
export type Delivery = { props: ReleaseProps };
type Slot = {
	name: string;
	host: Part;
	wrappers: Part[];
	replace: (host: ReactNode, wrappers: Part[]) => ReactNode;
};

// Keep the mounted sibling order. Callback matching follows the branch
// containing the control, even if that branch moved in the new render.
function siblingSlot(nodes: ReactNode[], scope: Part["type"]): Slot | undefined {
	let found: Slot | undefined;
	for (const [index, child] of nodes.entries()) {
		const slot = renderedSlot(child, scope);
		if (!slot) continue;
		if (found) return;
		found = {
			...slot,
			replace(value, wrappers) {
				const result = nodes.slice();
				result[index] = slot.replace(value, wrappers);
				return result;
			},
		};
	}
	return found;
}

function isControl(name: unknown): name is string {
	return (
		name === "image-cropper" ||
		name === "image-cropper-viewport" ||
		name === "image-cropper-selection" ||
		name === "image-cropper-handle"
	);
}
function wrapperProps(held: Part, current: Part | undefined) {
	if (current?.type === held.type && current.key === held.key) return current;
	if (!held.props.onPointerUp && !held.props.onPointerUpCapture) return held;
	return cloneElement(held, { onPointerUp: undefined, onPointerUpCapture: undefined });
}

// Match only ancestors of the same slot, from the host outwards. A wrapper
// may have the same tag and key as the host itself or as a decorative sibling.
export function renderedSlot(node: ReactNode, scope: Part["type"]): Slot | undefined {
	if (Array.isArray(node)) return siblingSlot(node, scope);
	if (!isValidElement<ReleaseProps>(node)) return;
	const part = node.type === scope ? node.props.part : node;
	if (!part) return;
	const name = part.props["data-slot"];
	if (isControl(name)) return { name, host: node, wrappers: [], replace: (value) => value };
	const slot = renderedSlot(part.props.children, scope);
	if (!slot) return;
	const depth = slot.wrappers.length;
	return {
		...slot,
		wrappers: [...slot.wrappers, part],
		replace(value, wrappers) {
			const wrapper = wrapperProps(part, wrappers[depth]);
			const children = slot.replace(value, wrappers);
			const next = Array.isArray(children)
				? cloneElement(wrapper, {}, ...children)
				: cloneElement(wrapper, { children });
			return node === part ? next : cloneElement(node, { part: next });
		},
	};
}

export function wrappedSlot(
	held: ReactNode,
	current: ReactNode,
	scope: Part["type"],
	merge: (held: ReactNode, current: ReactNode, isRenderSlot: boolean) => ReactNode,
) {
	const before = renderedSlot(held, scope);
	const after = renderedSlot(current, scope);
	if (!before || !after || before.name !== after.name) return;
	if (before.host === held && after.host === current) return;
	return before.replace(merge(before.host, after.host, true), after.wrappers);
}
