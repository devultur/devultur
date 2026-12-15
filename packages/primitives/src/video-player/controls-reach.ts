/**
 * How far the controls reach up from the player's bottom edge: from there to their top, without their top padding,
 * which only shades the video above the seek bar. Written on the player as `--dvltr-controls-reach`, so the big play
 * button and the caption keep above them however many rows they wrap to, as ui-sdk's parts write their own sizes for
 * CSS. With more than one group of controls (each its own part, by its `id`), the stack along the bottom edge counts:
 * the lowest group and those touching it, not a cluster apart from them, a title bar, or a group elsewhere.
 */
export const CONTROLS_REACH = "--dvltr-controls-reach";

export interface ControlsReach {
	/** The player's root: measured against, and written on. */
	attachRoot: (root: HTMLElement) => () => void;
	/** A group of controls to keep the big play button and the caption above. */
	attachControls: (controls: HTMLElement) => () => void;
}

// The group's top within the player, from offsets, which a transform (a dialog scaling in) doesn't change: a
// ResizeObserver wouldn't call back once it ends. Undefined when the group isn't laid out inside it.
function topWithin(group: HTMLElement, root: HTMLElement): number | undefined {
	let top = 0;
	let element: HTMLElement = group;
	while (element !== root) {
		top += element.offsetTop;
		// Not `instanceof HTMLElement`: a player in a frame has its own window's elements.
		const parent = element.offsetParent as HTMLElement | null;
		if (!parent) return undefined;
		// An offset parent outside the player (the player itself unpositioned): measure from the player's own.
		if (parent !== root && !root.contains(parent)) {
			return root.offsetParent === parent ? top - root.offsetTop : undefined;
		}
		element = parent;
	}
	return top;
}

interface Placed {
	top: number;
	bottom: number;
	/** Its top with its top padding: where the reach ends when it's the stack's top group. */
	edge: number;
}

// Where a group sits in the player, or undefined when it can't stand in the way: not rendered, rendered elsewhere (a
// portal), or parked below the bottom edge (a drawer).
function placeOf(group: HTMLElement, root: HTMLElement): Placed | undefined {
	if (!group.offsetParent || !root.contains(group)) return undefined;
	const top = topWithin(group, root);
	if (top === undefined || top >= root.clientHeight) return undefined;
	const bottom = top + group.offsetHeight;
	return { top, bottom, edge: top + (Number.parseFloat(getComputedStyle(group).paddingTop) || 0) };
}

// The stack along the bottom edge: the lowest group, if it ends in the bottom half, and every group touching or
// overlapping it, one row of seek bar above a row of buttons, say, however high a short player puts it. Not a cluster
// over the middle with a gap below it, nor a title bar, even one a short player brings down to the stack.
function reachOf(groups: HTMLElement[], root: HTMLElement): number {
	const placed = groups.flatMap((group) => placeOf(group, root) ?? []).sort((a, b) => b.bottom - a.bottom);
	const [lowest, ...rest] = placed;
	if (!lowest || lowest.bottom <= root.clientHeight / 2) return 0;
	let stackTop = lowest.top;
	let edge = lowest.edge;
	let pending = rest.filter((group) => group.top > 0.5);
	// Each group joining raises the stack, which another may now touch.
	for (let isGrowing = true; isGrowing; ) {
		isGrowing = false;
		const left: Placed[] = [];
		for (const group of pending) {
			if (group.bottom < stackTop - 0.5) {
				left.push(group);
				continue;
			}
			isGrowing = true;
			if (group.top < stackTop) stackTop = group.top;
			if (group.edge < edge) edge = group.edge;
		}
		pending = left;
	}
	return Math.max(0, root.clientHeight - edge);
}

// The elements between a group and the player: one sized to its content growing (a line of the app's own under the
// controls) moves the group without resizing it.
function boxesOf(group: HTMLElement, root: HTMLElement): HTMLElement[] {
	// Rendered elsewhere (a portal): not counted, so nothing above it to watch.
	if (!root.contains(group)) return [group];
	const boxes: HTMLElement[] = [];
	for (let element: HTMLElement | null = group; element && element !== root; element = element.parentElement) {
		boxes.push(element);
	}
	return boxes;
}

export function createControlsReach(): ControlsReach {
	let root: HTMLElement | null = null;
	const groups = new Set<HTMLElement>();
	let observer: ResizeObserver | undefined;
	const watched = new Set<HTMLElement>();
	// The root written to, which the player may let go of before its controls do.
	let written: HTMLElement | null = null;

	const clear = () => {
		written?.style.removeProperty(CONTROLS_REACH);
		written = null;
	};
	const watch = (boxes: Set<HTMLElement>) => {
		for (const box of watched) {
			if (boxes.has(box)) continue;
			observer?.unobserve(box);
			watched.delete(box);
		}
		for (const box of boxes) {
			if (watched.has(box)) continue;
			watched.add(box);
			observer?.observe(box, { box: "border-box" });
		}
	};
	const write = () => {
		const player = root;
		watch(new Set(player ? [...groups].flatMap((group) => boxesOf(group, player)) : []));
		// No controls: the stylesheet's fallbacks.
		if (!player || groups.size === 0) return clear();
		// Not laid out (hidden in a tab): nothing to measure, so what's there stays until it shows and resizes, as
		// ui-sdk's carousel skips a height of 0.
		if (player.clientHeight === 0) return;
		if (written !== player) clear();
		written = player;
		player.style.setProperty(CONTROLS_REACH, `${reachOf([...groups], player)}px`);
	};
	// Without one (a server, an old browser), the stylesheet's fallbacks apply: a single row of controls.
	// The element's own window's, as ui-sdk observes an element in a frame.
	const canObserve = (element: HTMLElement) => {
		const Observer = element.ownerDocument.defaultView?.ResizeObserver ?? globalThis.ResizeObserver;
		if (!Observer) return false;
		observer ??= new Observer(write);
		return true;
	};

	return {
		attachRoot: (element) => {
			root = element;
			if (!canObserve(element)) return () => {};
			observer?.observe(element, { box: "border-box" });
			write();
			return () => {
				observer?.unobserve(element);
				if (root === element) root = null;
				write();
			};
		},
		attachControls: (controls) => {
			if (!canObserve(controls)) return () => {};
			groups.add(controls);
			write();
			return () => {
				groups.delete(controls);
				write();
			};
		},
	};
}
