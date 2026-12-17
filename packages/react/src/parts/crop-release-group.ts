import { cloneElement, createContext, isValidElement, type ReactNode } from "react";
import { isCustom } from "./crop-observe";
import {
	groupPath,
	matchSiblings,
	matchWrappers,
	type Part,
	type ReleaseProps,
	renderedSlot,
} from "./crop-release-slot";
// An added parent is outside the mounted release path. Deliver its current
// bubble listeners once, after the control, unless propagation stopped.
export function inheritGroup(node: ReactNode, parents: Part[], scope: Part["type"]) {
	if (!parents.length || !isValidElement<ReleaseProps>(node)) return node;
	const part = node.type === scope ? node.props.part : node;
	if (!part) return node;
	const next = cloneElement(part, {
		onPointerUp(event) {
			part.props.onPointerUp?.(event);
			for (const parent of parents) {
				if (event.isPropagationStopped()) break;
				parent.props.onPointerUp?.(event);
			}
		},
	});
	return part === node ? next : cloneElement(node, { part: next });
}

// Only enter the group at the mounted member. A provider or other
// stable ancestor must still render its own children first.
export function joinsGroup(held: ReactNode, current: ReactNode, scope: Part["type"]) {
	if (!isValidElement(held) || renderedSlot(held, scope)?.host !== held || !groupPath(current, scope)) return false;
	return !!matchSiblings([current], scope)(held);
}

function hasRenderer(node: ReactNode, scope: Part["type"]) {
	const host = renderedSlot(node, scope)?.host;
	const part = host?.type === scope ? host.props.part : host;
	return !!part && "render" in part.props;
}
export function siblingGroups(nodes: ReactNode[], scope: Part["type"], covered: Part[]) {
	const candidates = new Map<ReactNode, ReactNode>();
	function expand(nodes: ReactNode[]): ReactNode[] {
		return nodes.flatMap((child) => {
			const group = groupPath(child, scope);
			if (!group) return [child];
			const added = group.wrappers.filter(
				(w) => !covered.includes(w) && typeof w.type === "string" && w.props.onPointerUp,
			);
			const leaves = expand(group.children).map((node) => inheritGroup(node, added, scope));
			for (const leaf of leaves) {
				if (
					group.wrappers.some(isCustom) ||
					renderedSlot(leaf, scope)?.wrappers.some(isCustom) ||
					(added.length && hasRenderer(leaf, scope))
				)
					candidates.set(leaf, child);
			}
			return leaves;
		});
	}
	const findBranch = matchSiblings(nodes, scope);
	const match = matchSiblings(expand(nodes), scope);
	function findSibling(child: ReactNode) {
		const next = match(child);
		if (!next || candidates.has(next)) return next;
		const path = renderedSlot(next, scope);
		if (!path?.wrappers.length) return next;
		// A newly inserted per-edge container is absent from the native event path.
		const prior = renderedSlot(child, scope);
		if (!prior || prior.name !== path.name) return next;
		const matched = matchWrappers(prior.wrappers, path.wrappers);
		const added = path.wrappers.filter(
			(w) => !matched.includes(w) && typeof w.type === "string" && w.props.onPointerUp,
		);
		if (!added.length) return next;
		return path.replace(inheritGroup(path.host, added, scope), path.wrappers);
	}
	function reconcile(
		child: ReactNode,
		merge: (before: ReactNode[], after: ReactNode[], covered: Part[]) => ReactNode[],
	) {
		const group = groupPath(child, scope);
		const branch = findBranch(child);
		if (!group) {
			if (
				isValidElement<ReleaseProps>(child) &&
				isValidElement<ReleaseProps>(branch) &&
				child.type === branch.type &&
				child.key === branch.key &&
				child.props.part?.type === branch.props.part?.type &&
				groupPath(branch, scope) &&
				(child.type === scope || isCustom(child))
			)
				return branch;
			return;
		}
		// If a member moved, its old parent is no longer on its path. In
		// that case deliver the current parent listeners per member.
		const split = group.children.some((member) => findBranch(member) && findBranch(member) !== branch);
		const next = split ? undefined : groupPath(branch, scope);
		if (
			next &&
			isValidElement<ReleaseProps>(child) &&
			isValidElement<ReleaseProps>(branch) &&
			child.type === scope &&
			branch.type === scope &&
			child.props.part?.type === branch.props.part?.type &&
			child.key === branch.key
		)
			return branch;
		const wrappers = matchWrappers(group.wrappers, next?.wrappers ?? []);
		const matched = wrappers.filter((w): w is Part => !!w);
		return group.replace(merge(group.children, nodes, [...covered, ...matched]), wrappers);
	}
	return { findSibling, reconcile, candidates };
}

// Resolve only the requested edge from the layout's output. Other siblings
// may use the same React key in a different group.
export const GroupParents = /* @__PURE__ */ createContext<Part[]>([]);
function nestedLayout(node: ReactNode, wrappers: Part[], parents: Part[]) {
	let index = wrappers.length - 1;
	while (index >= 0 && !isCustom(wrappers[index]!)) index--;
	if (index >= 0) return { node, parents: [...wrappers.slice(index + 1), ...parents] };
}
type Member = { node: ReactNode; parents: Part[] };
export function groupListener(
	output: ReactNode,
	source: ReactNode,
	scope: Part["type"],
	parents: Part[],
): Member | undefined {
	const group = groupPath(output, scope);
	if (group) {
		const layout = nestedLayout(output, group.wrappers, parents);
		if (layout) return layout;
		const child = matchSiblings(group.children, scope)(source);
		if (!child) return;
		return groupListener(child, source, scope, [...group.wrappers, ...parents]);
	}
	const path = renderedSlot(output, scope);
	if (!path) return;
	const layout = nestedLayout(output, path.wrappers, parents);
	if (layout) return layout;
	// Let the renderer supply its final listener before attaching the parents.
	if (path.host.type === scope) return { node: path.host, parents: [...path.wrappers, ...parents] };
	return { node: inheritGroup(path.host, [...path.wrappers, ...parents], scope), parents: [] };
}
