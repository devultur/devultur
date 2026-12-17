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
	candidate?: ReactNode;
	retired?: boolean;
	"data-slot"?: string;
	children?: ReactNode;
	onPointerUp?: PointerEventHandler;
	onPointerUpCapture?: PointerEventHandler;
};

export type Part = ReactElement<ReleaseProps>;
export type Delivery = { member?: ReactNode; props: ReleaseProps; replacement?: Part[] };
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
	let ambiguous = false;
	for (const [index, child] of nodes.entries()) {
		const slot = renderedSlot(child, scope);
		if (!slot) continue;
		// A component with no visible children could be a forwarded part or
		// just an icon. A concrete SDK slot takes priority in either order.
		if (found) {
			const priority = (name: Slot["name"]) => (isControl(name) ? 1 : 0);
			const rank = priority(slot.name) - priority(found.name);
			if (rank === 0) ambiguous = true;
			if (rank <= 0) continue;
			ambiguous = false;
		}
		found = {
			...slot,
			replace(value, wrappers) {
				const result = nodes.slice();
				result[index] = slot.replace(value, wrappers);
				return result;
			},
		};
	}
	return ambiguous ? undefined : found;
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
function rolesIn(node: ReactNode, scope: Part["type"]): Slot[] {
	if (Array.isArray(node)) return node.flatMap((child) => rolesIn(child, scope));
	if (!isValidElement<ReleaseProps>(node)) return [];
	const candidate = node.type === scope ? node.props.part : node;
	if (!candidate) return [];
	if (isControl(candidate.props["data-slot"]) || publicSlot(candidate)) {
		const slot = renderedSlot(node, scope);
		return slot ? [slot] : [];
	}
	return rolesIn(candidate.props.children, scope);
}
export function matchSiblings(current: ReactNode[], scope: Part["type"]) {
	const keyed = new Map<string, Part | undefined>();
	const roles = new Map<Slot["name"], Map<string | undefined, ReactNode>>();
	for (const child of current) {
		if (isValidElement<ReleaseProps>(child) && child.key !== null)
			keyed.set(child.key, keyed.has(child.key) ? undefined : child);
		for (const slot of rolesIn(child, scope)) {
			const positions = roles.get(slot.name) ?? new Map<string | undefined, ReactNode>();
			const edge = position(slot, scope);
			positions.set(edge, positions.has(edge) ? undefined : child);
			roles.set(slot.name, positions);
		}
	}
	return (child: ReactNode) => {
		const explicit = isValidElement(child) && child.key !== null ? keyed.get(child.key) : undefined;
		const slots = rolesIn(child, scope);
		// Keys are only local to a parent. A key that survived flattening
		// cannot override a different control position.
		if (explicit) {
			const peers = rolesIn(explicit, scope);
			const matches = (a: Slot, b: Slot) => a.name === b.name && position(a, scope) === position(b, scope);
			if (!slots.length || slots.some((slot) => peers.some((peer) => matches(slot, peer)))) return explicit;
		}
		let fallback: ReactNode;
		for (const slot of slots) {
			const match = roles.get(slot.name)?.get(position(slot, scope));
			if (!match) continue;
			if (typeof slot.name === "string") return match;
			fallback = match;
		}
		return fallback;
	};
}

export function isControl(name: unknown): name is string {
	return typeof name === "string" && /^(image-cropper|image-cropper-(viewport|selection|handle))$/.test(name);
}
function wrapperProps(held: Part, current: Part | undefined) {
	if (current?.type === held.type && current.key === held.key) return current;
	if (!held.props.onPointerUp && !held.props.onPointerUpCapture) return held;
	return cloneElement(held, { onPointerUp: undefined, onPointerUpCapture: undefined });
}

// The mounted outer parent survives edits farther down the path. Match
// its key and type before looking for inner wrappers of the same type.
export function matchWrappers(before: Part[], after: Part[]) {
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

	return {
		...slot,
		wrappers: [...slot.wrappers, part],
		replace: wrap(node, part, slot),
	};
}

function wrap(node: Part, part: Part, slot: Pick<Slot, "wrappers" | "replace">): Slot["replace"] {
	const depth = slot.wrappers.length;
	return (value, wrappers) => {
		const wrapper = wrapperProps(part, wrappers[depth]);
		const children = slot.replace(value, wrappers);
		const next = Array.isArray(children) ? cloneElement(wrapper, {}, ...children) : cloneElement(wrapper, { children });
		return node === part ? next : cloneElement(node, { part: next, retired: !wrappers[depth] });
	};
}
// A shared layout can change depth around several controls. Preserve
// the mounted path down to the sibling list and reconcile the list itself.

type GroupPath = Pick<Slot, "wrappers" | "replace"> & { children: ReactNode[] };
export function groupPath(node: ReactNode, scope: Part["type"]): GroupPath | undefined {
	if (Array.isArray(node)) {
		const groups = node.map((child) => groupPath(child, scope));
		const index = groups.findIndex(Boolean);
		const nested = groups[index];
		const separate = node.some((child, i) => i !== index && rolesIn(child, scope).length > 0);
		if (nested && !separate && groups.filter(Boolean).length === 1) {
			return {
				...nested,
				replace(items, matches) {
					const result = node.slice();
					result[index] = nested.replace(items, matches);
					return result;
				},
			};
		}
		if (rolesIn(node, scope).length < 2) return;
		return { children: node, wrappers: [], replace: (items) => items };
	}
	if (!isValidElement<ReleaseProps>(node)) return;
	const parent = node.type === scope ? node.props.part : node;
	if (!parent || isControl(parent.props["data-slot"]) || publicSlot(parent)) return;
	const nested = groupPath(parent.props.children, scope);
	if (!nested) return;
	return { ...nested, wrappers: [...nested.wrappers, parent], replace: wrap(node, parent, nested) };
}
type MergeGroup = (prior: ReactNode[], next: ReactNode[], added: Part[]) => ReactNode;
function mergeGroup(held: ReactNode, current: ReactNode, scope: Part["type"], merge: MergeGroup) {
	const before = groupPath(held, scope);
	if (!before) return;
	const after = groupPath(current, scope);
	if (!after || (before.children === held && after.children === current)) return;
	const matches = matchWrappers(before.wrappers, after.wrappers);
	const added = after.wrappers.filter((wrapper) => !matches.includes(wrapper));
	return before.replace(merge(before.children, after.children, added), matches);
}
export function wrappedSlot(
	held: ReactNode,
	current: ReactNode,
	scope: Part["type"],
	merge: (held: ReactNode, current: ReactNode, isRenderSlot: boolean) => ReactNode,
	mergeChildren: MergeGroup,
) {
	const before = renderedSlot(held, scope);
	const after = renderedSlot(current, scope);
	if (!before || !after || !isControl(before.name)) {
		const group = mergeGroup(held, current, scope, mergeChildren);
		if (group !== undefined) return group;
		if (Array.isArray(held) && Array.isArray(current) && groupPath(held, scope) && groupPath(current, scope)) return;
	}
	if (!before || !after) return;
	if (before.name !== after.name) return;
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
