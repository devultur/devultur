import { cloneElement, isValidElement, type PointerEventHandler, type ReactElement, type ReactNode } from "react";
import {
	ImageCropperSelection,
	ImageCropperViewport,
	ImageCropperHandle as SdkHandle,
} from "@ui-sdk/react/image-cropper";
import { ImageCropperHandle } from "./crop-handle";

export type ReleaseProps = {
	position?: string;
	part?: Part;
	delivery?: Delivery;
	retired?: boolean;
	"data-slot"?: string;
	children?: ReactNode;
	onPointerUp?: PointerEventHandler;
	onPointerUpCapture?: PointerEventHandler;
};

export type Part = ReactElement<ReleaseProps>;
export type Delivery = { props: ReleaseProps; replacement?: Part[] };
type Slot = {
	name: string | object;
	host: Part;
	wrappers: Part[];
	replace: (host: ReactNode, wrappers: (Part | undefined)[]) => ReactNode;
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

// A user layout can surround the public part before the SDK creates its
// host. Use the part's role there and the SDK slot inside its renderer.
function publicSlot(part: Part) {
	let type: unknown = part.type;
	while (
		type &&
		typeof type === "object" &&
		"$$typeof" in type &&
		type.$$typeof === Symbol.for("react.memo") &&
		"type" in type
	)
		type = type.type;
	if (type === ImageCropperHandle || type === SdkHandle) return `public-handle-${part.props.position}`;
	if (type === ImageCropperViewport) return "public-viewport";
	if (type === ImageCropperSelection) return "public-selection";
	// Custom leaf components are opaque until React renders them. A unique
	// component type can identify a branch without executing that component.
	if (
		part.props.children == null &&
		(typeof type === "function" || (type && typeof type === "object" && "render" in type))
	)
		return type;
}
function position(slot: Slot, scope: Part["type"]) {
	const { host } = slot;
	return (host.type === scope ? host.props.part : host)?.props.position;
}

// An unkeyed handle can move with its wrapper. Only match a unique role
// and position, keeping a consumer's explicit key as the first choice.
export function matchSiblings(current: ReactNode[], scope: Part["type"]) {
	const keyed = new Map<string, Part>();
	const roles = new Map<Slot["name"], Map<string | undefined, ReactNode>>();
	for (const child of current) {
		if (isValidElement<ReleaseProps>(child) && child.key !== null) keyed.set(child.key, child);
		const slot = renderedSlot(child, scope);
		if (!slot) continue;
		const positions = roles.get(slot.name) ?? new Map<string | undefined, ReactNode>();
		const edge = position(slot, scope);
		positions.set(edge, positions.has(edge) ? undefined : child);
		roles.set(slot.name, positions);
	}
	return (child: ReactNode) => {
		const explicit = isValidElement(child) && child.key !== null ? keyed.get(child.key) : undefined;
		if (explicit) return explicit;
		const slot = renderedSlot(child, scope);
		return slot && roles.get(slot.name)?.get(position(slot, scope));
	};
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

// The mounted outer parent survives edits farther down the path. Match
// its key and type before looking for inner wrappers of the same type.
function matchWrappers(before: Part[], after: Part[]) {
	const matches: (Part | undefined)[] = Array(before.length);
	let limit = after.length;
	for (let index = before.length - 1; index >= 0; index--) {
		const held = before[index]!;
		for (let candidate = limit - 1; candidate >= 0; candidate--) {
			const next = after[candidate]!;
			if (held.type !== next.type || held.key !== next.key) continue;
			matches[index] = next;
			limit = candidate;
			break;
		}
	}
	return matches;
}
export function renderedSlot(node: ReactNode, scope: Part["type"]): Slot | undefined {
	if (Array.isArray(node)) return siblingSlot(node, scope);
	if (!isValidElement<ReleaseProps>(node)) return;
	const part = node.type === scope ? node.props.part : node;
	if (!part) return;
	const name = part.props["data-slot"];
	if (isControl(name)) return { name, host: node, wrappers: [], replace: (value) => value };
	const role = publicSlot(part);
	if (role) return { name: role, host: node, wrappers: [], replace: (value) => value };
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
			return node === part ? next : cloneElement(node, { part: next, retired: !wrappers[depth] });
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
	const isPublic = typeof before.name !== "string" || before.name.startsWith("public-");
	// Direct public siblings are already reconciled by their keys and positions.
	if (isPublic && !before.wrappers.length && !after.wrappers.length) return;
	// Public components still have to render their current children. Their own
	// LayoutOutput retains the DOM target after the SDK has resolved the props.
	const host =
		isPublic && before.host.type === after.host.type && before.host.key === after.host.key
			? after.host
			: merge(before.host, after.host, true);
	return before.replace(host, matchWrappers(before.wrappers, after.wrappers));
}

// Resolve an incoming layout through React when it can change handlers
// internally (for example, by cloning the control).
export function needsLayout(before: Slot, after: Slot) {
	const paired = matchWrappers(before.wrappers, after.wrappers);
	return after.wrappers.some(
		(wrapper) =>
			!paired.includes(wrapper) &&
			(typeof wrapper.type === "function" ||
				(typeof wrapper.type === "object" &&
					("type" in wrapper.type || "render" in wrapper.type || "_init" in wrapper.type))),
	);
}

// A replacement can attach a handler to the container it renders. Keep
// dispatch on the mounted element so React still supplies currentTarget.
export function replacementPath(node: ReactNode, delivery: Delivery, scope: Part["type"]) {
	const path = renderedSlot(node, scope);
	if (!path || path.name !== delivery.props["data-slot"]) return node;
	const mounted = path.wrappers.filter((part) => typeof part.type === "string");
	function incomingProps(part: Part) {
		const incoming = delivery.replacement?.filter((item) => typeof item.type === "string") ?? [];
		const matches = matchWrappers(mounted, incoming);
		const match = matches[mounted.indexOf(part)];
		if (match) return match.props;
		// When both components replace their outer container, the mounted
		// container remains the event target until the end of dispatch.
		const outer = incoming.at(-1);
		if (part === mounted.at(-1) && outer && !matches.includes(outer)) return outer.props;
	}
	const wrappers = path.wrappers.map((part) => {
		if (typeof part.type !== "string") return part;
		return cloneElement(part, {
			onPointerUpCapture: (event) => incomingProps(part)?.onPointerUpCapture?.(event),
			onPointerUp: (event) => incomingProps(part)?.onPointerUp?.(event),
		});
	});
	return path.replace(path.host, wrappers);
}
