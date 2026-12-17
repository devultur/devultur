import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";

type ElementWithChildren = ReactElement<{ children?: ReactNode }>;
type Slot = {
	name: string;
	host: ElementWithChildren;
	replace: (value: ReactNode, current: ReactNode) => ReactNode;
};
type ReadSlot = (element: ElementWithChildren) => string | undefined;

// Only an unambiguous slot can be matched across different wrappers. When
// several controls share a layout the ordinary keyed reconciliation applies.
function siblingSlot(nodes: ReactNode[], read: ReadSlot): Slot | undefined {
	let found: Slot | undefined;
	for (const [index, child] of nodes.entries()) {
		const slot = renderedSlot(child, read);
		if (!slot) continue;
		if (found) return;
		found = {
			...slot,
			replace(value, current) {
				const result = nodes.slice();
				result[index] = slot.replace(value, Array.isArray(current) ? current[index] : undefined);
				return result;
			},
		};
	}
	return found;
}

// Keep the committed path to the control for the duration of pointerup.
// Its props and event handlers come from the latest render.
export function renderedSlot(node: ReactNode, read: ReadSlot): Slot | undefined {
	if (Array.isArray(node)) return siblingSlot(node, read);
	if (!isValidElement<{ children?: ReactNode }>(node)) return;
	const name = read(node);
	if (name === "image-cropper" || name?.startsWith("image-cropper-"))
		return { name, host: node, replace: (value) => value };
	const slot = renderedSlot(node.props.children, read);
	if (!slot) return;
	return {
		...slot,
		replace(value, current) {
			const wrapper =
				isValidElement<{ children?: ReactNode }>(current) && current.type === node.type && current.key === node.key
					? current
					: node;
			const children = slot.replace(value, wrapper.props.children);
			return Array.isArray(children) ? cloneElement(wrapper, {}, ...children) : cloneElement(wrapper, { children });
		},
	};
}

export function wrappedSlot(
	held: ReactNode,
	current: ReactNode,
	read: ReadSlot,
	merge: (held: ReactNode, current: ReactNode, isRenderSlot: boolean) => ReactNode,
) {
	const before = renderedSlot(held, read);
	const after = renderedSlot(current, read);
	if (!before || !after || before.name !== after.name) return;
	if (before.host === held && after.host === current) return;
	return before.replace(merge(before.host, after.host, true), current);
}
