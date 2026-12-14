/**
 * How far the controls reach up from the player's bottom edge: from there to their top, without their top padding,
 * which only shades the video above the seek bar. Written on the player as `--dvltr-controls-reach`, so the big play
 * button and the caption keep above them however many rows they wrap to, as ui-sdk's parts write their own sizes for
 * CSS. With more than one group of controls (each its own part, by its `id`), the one nearest the bottom edge counts;
 * one hidden, or along the top half (a title bar), doesn't.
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
		const parent = element.offsetParent;
		if (!(parent instanceof HTMLElement)) return undefined;
		// An offset parent outside the player (the player itself unpositioned): measure from the player's own.
		if (parent !== root && !root.contains(parent)) {
			return root.offsetParent === parent ? top - root.offsetTop : undefined;
		}
		element = parent;
	}
	return top;
}

interface Placed {
	bottom: number;
	reach: number;
}

// Where a group sits in the player, or undefined when it doesn't stand in the way: hidden, or along the top half,
// like a title bar, clear of what sits over the middle and above the bottom.
function placeOf(group: HTMLElement, root: HTMLElement): Placed | undefined {
	// Not rendered (`display: none`).
	if (!group.offsetParent) return undefined;
	const style = getComputedStyle(group);
	if (style.visibility === "hidden") return undefined;
	const top = topWithin(group, root);
	if (top === undefined) return undefined;
	const height = root.clientHeight;
	const bottom = top + group.offsetHeight;
	if (bottom <= height / 2) return undefined;
	return { bottom, reach: height - (top + (Number.parseFloat(style.paddingTop) || 0)) };
}

// The group nearest the bottom edge, not a cluster over the middle above it; of groups along that edge, the one
// reaching highest.
function reachOf(groups: HTMLElement[], root: HTMLElement): number {
	let nearest: Placed | undefined;
	for (const group of groups) {
		const placed = placeOf(group, root);
		if (!placed) continue;
		const isLower = !nearest || placed.bottom > nearest.bottom + 0.5;
		const isAlongside = nearest && Math.abs(placed.bottom - nearest.bottom) <= 0.5 && placed.reach > nearest.reach;
		if (isLower || isAlongside) nearest = placed;
	}
	return Math.max(0, nearest?.reach ?? 0);
}

// The elements between a group and the player: one growing (a line of the app's own under the controls) moves the
// group without resizing it.
function boxesOf(group: HTMLElement, root: HTMLElement): HTMLElement[] {
	// Rendered elsewhere (a portal): not measured, so nothing above it to watch.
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
		if (written !== player) clear();
		written = player;
		player.style.setProperty(CONTROLS_REACH, `${reachOf([...groups], player)}px`);
	};
	// Without one (a server, an old browser), the stylesheet's fallbacks apply: a single row of controls.
	const canObserve = () => {
		if (typeof ResizeObserver === "undefined") return false;
		observer ??= new ResizeObserver(write);
		return true;
	};

	return {
		attachRoot: (element) => {
			root = element;
			if (!canObserve()) return () => {};
			observer?.observe(element, { box: "border-box" });
			write();
			return () => {
				observer?.unobserve(element);
				if (root === element) root = null;
				write();
			};
		},
		attachControls: (controls) => {
			if (!canObserve()) return () => {};
			groups.add(controls);
			write();
			return () => {
				groups.delete(controls);
				write();
			};
		},
	};
}
