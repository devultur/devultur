import { cloneElement, isValidElement, type ReactNode } from "react";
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
			if (isValidElement(child) && child.type === scope) for (const leaf of leaves) candidates.set(leaf, child);
			return leaves;
		});
	}
	const findBranch = matchSiblings(nodes, scope);
	const findSibling = matchSiblings(expand(nodes), scope);
	function reconcile(
		child: ReactNode,
		merge: (before: ReactNode[], after: ReactNode[], covered: Part[]) => ReactNode[],
	) {
		const group = groupPath(child, scope);
		if (!group) return;
		const branch = findBranch(child);
		const next = groupPath(branch, scope);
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
export function groupListener(output: ReactNode, source: ReactNode, scope: Part["type"]) {
	const group = groupPath(output, scope);
	if (!group) return;
	const child = matchSiblings(group.children, scope)(source);
	const selected = inheritGroup(child, group.wrappers, scope);
	const host = renderedSlot(selected, scope)?.host;
	return (host?.type === scope ? host.props.part : host)?.props;
}
