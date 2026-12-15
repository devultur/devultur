/**
 * How far the controls reach up from the player's bottom edge: from there to their top, without their top padding,
 * which only shades the video above the seek bar. Written on the player as `--dvltr-controls-reach`, so the big play
 * button and the caption keep above them however many rows they wrap to, as ui-sdk's parts write their own sizes for
 * CSS. With more than one group of controls (each its own part, by its `id`), the stack along the bottom edge counts:
 * the lowest group and those resting on it, laid out from the bottom as it is, not a cluster apart from them, a title
 * bar, or a group elsewhere.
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

// How far apart two offsets can read for edges that meet, each rounded on its own: ui-sdk's layout takes a gap under a
// pixel as rounding too.
const ROUNDING = 1;

interface Placed {
	top: number;
	bottom: number;
	/** Its top with its top padding: where the reach ends when it's the stack's top group. */
	edge: number;
	/** Where it's laid out from: the bottom of its margin box, or of its wrapper's (the player's child it's in). */
	base: number;
}

const marginBottomOf = (element: Element) => Number.parseFloat(getComputedStyle(element).marginBottom) || 0;

// The bottom of the margin box of the player's child a group is in: the player's bottom edge, or where a bar floats,
// for one laid out from there.
function baseOf(group: HTMLElement, bottom: number, root: HTMLElement): number {
	let container: HTMLElement = group;
	while (container.parentElement && container.parentElement !== root) container = container.parentElement;
	if (container === group) return bottom + marginBottomOf(group);
	const top = topWithin(container, root);
	return top === undefined ? bottom : top + container.offsetHeight + marginBottomOf(container);
}

// Where a group sits in the player, or undefined when it can't stand in the way: not rendered, rendered elsewhere (a
// portal), or parked below the bottom edge (a drawer).
function placeOf(group: HTMLElement, root: HTMLElement): Placed | undefined {
	if (!group.offsetParent || !root.contains(group)) return undefined;
	const top = topWithin(group, root);
	if (top === undefined || top >= root.clientHeight) return undefined;
	const bottom = top + group.offsetHeight;
	const edge = top + (Number.parseFloat(getComputedStyle(group).paddingTop) || 0);
	return { top, bottom, edge, base: baseOf(group, bottom, root) };
}

// The stack along the bottom edge: the lowest group, if it ends in the bottom half, and the groups resting on it that
// are laid out from the bottom as it is, one row of seek bar above a row of buttons, say, however high a short player
// puts it. Never a group from the top edge (a rail down the side), and never one laid out apart, like a cluster over the
// middle or a title bar, even one a short player brings down to the stack.
function reachOf(groups: HTMLElement[], root: HTMLElement): number {
	// Lowest first; of two ending together, the one starting lower (a bar before a rail down the side).
	const placed = groups
		.flatMap((group) => placeOf(group, root) ?? [])
		.sort((a, b) => b.bottom - a.bottom || b.top - a.top);
	const [lowest, ...rest] = placed;
	if (!lowest || lowest.bottom <= root.clientHeight / 2) return 0;
	const stack = [lowest];
	let pending = rest.filter((group) => group.top > ROUNDING && Math.abs(group.base - lowest.base) <= ROUNDING);
	// Each group joining raises the stack, which another may now rest on.
	for (let isGrowing = true; isGrowing; ) {
		const stackTop = Math.min(...stack.map((group) => group.top));
		const joining = pending.filter((group) => group.bottom >= stackTop - ROUNDING);
		stack.push(...joining);
		pending = pending.filter((group) => !joining.includes(group));
		isGrowing = joining.length > 0;
	}
	return Math.max(0, root.clientHeight - Math.min(...stack.map((group) => group.edge)));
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
