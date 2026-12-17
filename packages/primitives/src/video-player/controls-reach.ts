/**
 * How far the controls reach up from the player's bottom edge: from there to their top, without their top padding,
 * which only shades the video above the seek bar. Written on the player as `--dvltr-controls-reach`, so the big play
 * button and the caption keep above them however many rows they wrap to, as ui-sdk's parts write their own sizes for
 * CSS. With more than one group of controls (each its own part, by its `id`), the lowest one counts, with the groups
 * the app stacked it with in an element of its own; not one laid out on its own, like a title bar, or one elsewhere.
 */
export const CONTROLS_REACH = "--dvltr-controls-reach";

// What may move the controls without resizing anything or changing an attribute: a transition or an animation that
// ends, and a `:hover` or `:focus` rule. Captured in the player, as ui-sdk listens for them: a control may stop them on
// the way up.
const MOVING_EVENTS = [
	"transitionend",
	"transitioncancel",
	"animationend",
	"animationcancel",
	"pointerover",
	"pointerout",
	"focusin",
	"focusout",
] as const;

// And what nothing tells of (an endless animation, one of `element.animate`, a stylesheet that changed) is looked for
// this often, in milliseconds, as ui-sdk's popups look while open.
const SLOW_CHECK_MS = 500;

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
		if (parent === root) return top;
		// An offset parent outside the player (the player itself unpositioned): measure from the player's own.
		if (!root.contains(parent)) {
			return root.offsetParent === parent ? top - root.offsetTop - root.clientTop : undefined;
		}
		// An offset runs from its parent's padding edge: past the parent's top border, as ui-sdk's layout adds it.
		top += parent.clientTop;
		element = parent;
	}
	return top;
}

// How far apart two edges that meet can read: each offset is rounded on its own, once per offset parent.
const ROUNDING = 2;

interface Placed {
	top: number;
	bottom: number;
	/** Its top with its top padding: where the reach ends when it's the stack's top group. */
	edge: number;
	/** The player's child it's in: an element of the app's own, or the group itself. */
	container: Element;
}

function containerOf(group: HTMLElement, root: HTMLElement): Element {
	let element: Element = group;
	while (element.parentElement && element.parentElement !== root) element = element.parentElement;
	return element;
}

// Where a group sits in the player, or undefined when it can't stand in the way: not rendered, rendered elsewhere (a
// portal), or parked below the bottom edge (a drawer).
function placeOf(group: HTMLElement, root: HTMLElement): Placed | undefined {
	if (!group.offsetParent || !root.contains(group)) return undefined;
	const top = topWithin(group, root);
	// Starting at the bottom edge, within the offsets' rounding: parked there, not standing in the way.
	if (top === undefined || top >= root.clientHeight - ROUNDING) return undefined;
	const bottom = top + group.offsetHeight;
	const edge = top + (Number.parseFloat(getComputedStyle(group).paddingTop) || 0);
	return { top, bottom, edge, container: containerOf(group, root) };
}

// The lowest group, if it ends in the bottom half, with the groups the app stacked it with in an element of its own:
// those resting on it or beside it, a seek row over a row of buttons, say, however high a short player puts it. A
// group laid out on its own, as the player's child, stands apart: a title bar, a cluster over the middle, a rail down
// the side.
function reachOf(groups: HTMLElement[], root: HTMLElement): number {
	const placed = groups.flatMap((group) => placeOf(group, root) ?? []);
	// One from the top edge (a rail down the side) is the lowest only alone, even beside a bar floating over the edge.
	const fromBelowTop = placed.filter((group) => group.top > ROUNDING);
	const candidates = fromBelowTop.length > 0 ? fromBelowTop : placed;
	const lowestBottom = Math.max(...candidates.map((group) => group.bottom));
	// Of the groups ending there, the one starting lowest: a bar, not a rail down the side ending with it.
	const lowest = candidates
		.filter((group) => group.bottom >= lowestBottom - ROUNDING)
		.reduce<Placed | undefined>((found, group) => (found && found.top >= group.top ? found : group), undefined);
	if (!lowest || lowest.bottom <= root.clientHeight / 2) return 0;
	const stack = [lowest];
	let pending = placed.filter((group) => group !== lowest && group.container === lowest.container);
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

// The group, and the app's own elements around it up to the player with what's in them: a line under the controls
// growing moves the group without resizing it, nor its wrapper when that has a height of its own.
function boxesOf(group: HTMLElement, root: HTMLElement): Element[] {
	const boxes: Element[] = [group];
	// Rendered elsewhere (a portal): not counted, so nothing above it to watch.
	if (!root.contains(group)) return boxes;
	for (let wrapper = group.parentElement; wrapper && wrapper !== root; wrapper = wrapper.parentElement) {
		boxes.push(wrapper, ...wrapper.children);
	}
	return boxes;
}

export function createControlsReach(): ControlsReach {
	let root: HTMLElement | null = null;
	const groups = new Set<HTMLElement>();
	let observer: ResizeObserver | undefined;
	// A group's own margin, or a wrapper's, or a rule on the player's state moves it without resizing anything: their
	// attributes and the player's are watched too, as ui-sdk's popups watch attributes for layout that moves.
	let restyles: MutationObserver | undefined;
	let restyled: HTMLElement | null = null;
	const watched = new Set<Element>();
	let slowCheck: ReturnType<typeof setInterval> | undefined;
	// The root written to, which the player may let go of before its controls do.
	let written: HTMLElement | null = null;

	const clear = () => {
		written?.style.removeProperty(CONTROLS_REACH);
		written = null;
	};
	const watch = (boxes: Set<Element>, player: HTMLElement | null) => {
		const count = watched.size;
		let isChanged = restyled !== player;
		for (const box of watched) {
			if (boxes.has(box)) continue;
			observer?.unobserve(box);
			watched.delete(box);
			isChanged = true;
		}
		for (const box of boxes) {
			if (watched.has(box)) continue;
			watched.add(box);
			observer?.observe(box, { box: "border-box" });
		}
		if (!isChanged && watched.size === count) return;
		// A MutationObserver can't let go of one element: start over with the current set.
		restyles?.disconnect();
		restyled = player;
		if (watched.size === 0) return;
		// With their children: one coming or going moves the others in a box that keeps its size.
		for (const box of [...watched, ...(player ? [player] : [])])
			restyles?.observe(box, { attributes: true, childList: true });
	};
	const write = () => {
		const player = root;
		watch(new Set(player ? [...groups].flatMap((group) => boxesOf(group, player)) : []), player);
		// No controls: the stylesheet's fallbacks. Nor anything to look for in a frame the app took out of the page without
		// unmounting the player.
		if (!player?.ownerDocument.defaultView || groups.size === 0) {
			clearInterval(slowCheck);
			slowCheck = undefined;
			return clear();
		}
		slowCheck ??= setInterval(write, SLOW_CHECK_MS);
		// Not laid out (hidden in a tab): nothing to measure, so what's there stays until it shows and resizes, as
		// ui-sdk's carousel skips a height of 0.
		if (player.clientHeight === 0) return;
		if (written !== player) clear();
		written = player;
		// Only a new reach touches the player's style, which is watched with its attributes.
		const reach = `${reachOf([...groups], player)}px`;
		if (player.style.getPropertyValue(CONTROLS_REACH) !== reach) player.style.setProperty(CONTROLS_REACH, reach);
	};
	// Without one (a server, an old browser), the stylesheet's fallbacks apply: a single row of controls.
	// The element's own window's, as ui-sdk observes an element in a frame.
	const canObserve = (element: HTMLElement) => {
		const view = element.ownerDocument.defaultView;
		const Observer = view?.ResizeObserver ?? globalThis.ResizeObserver;
		if (!Observer) return false;
		observer ??= new Observer(write);
		const Restyles = view?.MutationObserver ?? globalThis.MutationObserver;
		if (Restyles) restyles ??= new Restyles(write);
		return true;
	};

	return {
		attachRoot: (element) => {
			root = element;
			if (!canObserve(element)) return () => {};
			observer?.observe(element, { box: "border-box" });
			// A media query moves the controls without a change the player sees: measured as the window resizes too.
			const view = element.ownerDocument.defaultView;
			for (const type of MOVING_EVENTS) element.addEventListener(type, write, true);
			view?.addEventListener("resize", write);
			write();
			return () => {
				observer?.unobserve(element);
				for (const type of MOVING_EVENTS) element.removeEventListener(type, write, true);
				view?.removeEventListener("resize", write);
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
