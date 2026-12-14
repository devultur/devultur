/**
 * How far the controls reach up from the player's bottom edge: from there to their top, without their top padding,
 * which only shades the video above the seek bar. Written on the player as `--dvltr-controls-reach`, so the big play
 * button and the caption keep above them however many rows they wrap to, as ui-sdk's parts write their own sizes for
 * CSS. With more than one group of controls, the one reaching highest counts; one hidden, or along the top (a title
 * bar), doesn't.
 */
export const CONTROLS_REACH = "--dvltr-controls-reach";

const PLAYER = '[data-slot="video-player"]';
const CONTROLS = '[data-slot="video-player-controls"]';

export interface ControlsReach {
	/** The player's root: measured against, and written on. */
	attachRoot: (root: HTMLElement) => () => void;
	/** The controls part, bound: the player has controls to keep the big play button and the caption above. */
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

function reachOf(group: HTMLElement, root: HTMLElement): number {
	// Not rendered (`display: none`).
	if (!group.offsetParent) return 0;
	const top = topWithin(group, root);
	if (top === undefined) return 0;
	const height = root.clientHeight;
	// Along the top half, like a title bar: not in the way of what sits over the middle and above the bottom.
	if (top + group.offsetHeight <= height / 2) return 0;
	const padding = Number.parseFloat(getComputedStyle(group).paddingTop) || 0;
	return height - (top + padding);
}

// The player's own groups, not a player's inside it. Found in the page, since ui-sdk binds the parts of one slot
// without a key one at a time: a second group would take the first one's binding.
const groupsOf = (root: HTMLElement) =>
	Array.from(root.querySelectorAll<HTMLElement>(CONTROLS)).filter((group) => group.closest(PLAYER) === root);

export function createControlsReach(): ControlsReach {
	let root: HTMLElement | null = null;
	let bound = 0;
	let observer: ResizeObserver | undefined;
	const watched = new Set<HTMLElement>();
	// The root written to, which the player may let go of before its controls do.
	let written: HTMLElement | null = null;

	const clear = () => {
		written?.style.removeProperty(CONTROLS_REACH);
		written = null;
	};
	const watch = (groups: HTMLElement[]) => {
		for (const group of watched) {
			if (groups.includes(group)) continue;
			observer?.unobserve(group);
			watched.delete(group);
		}
		for (const group of groups) {
			if (watched.has(group)) continue;
			observer?.observe(group, { box: "border-box" });
			watched.add(group);
		}
	};
	const write = () => {
		if (!root || bound === 0) {
			watch([]);
			return clear();
		}
		const groups = groupsOf(root);
		watch(groups);
		let reach = 0;
		for (const group of groups) reach = Math.max(reach, reachOf(group, root));
		if (written !== root) clear();
		written = root;
		root.style.setProperty(CONTROLS_REACH, `${Math.max(0, reach)}px`);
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
		attachControls: () => {
			if (!canObserve()) return () => {};
			bound++;
			write();
			return () => {
				bound--;
				// The others still count; with none left, the fallbacks do.
				write();
			};
		},
	};
}
