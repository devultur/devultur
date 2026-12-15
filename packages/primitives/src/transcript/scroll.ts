// Keeps the line playing in view inside the transcript, never scrolling the page, and leaves the view alone for a
// while after the viewer moves it.

/** After the viewer scrolls the transcript, how long it waits before following the playing line again. */
export const FOLLOW_PAUSE_MS = 3000;

type Behavior = "auto" | "smooth";

// Center a line inside the panel without moving the page. A restored keyboard
// position can differ from the playing line.
export function reveal(
	root: HTMLElement,
	behavior: Behavior,
	line = root.querySelector<HTMLElement>('[data-slot="transcript-cue"][data-active]'),
) {
	if (!line) return;
	const box = root.getBoundingClientRect();
	const item = line.getBoundingClientRect();
	if (item.top >= box.top && item.bottom <= box.bottom) return;
	const top = root.scrollTop + (item.top - box.top) - (box.height - item.height) / 2;
	// A DOM without smooth scrolling, like jsdom's, jumps there.
	if (typeof root.scrollTo !== "function") {
		root.scrollTop = top;
		return;
	}
	const isReduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
	root.scrollTo({ top, behavior: isReduced ? "auto" : behavior });
}

interface Watched {
	subscribe: (listener: () => void) => () => void;
	/** The line playing, and the list it's in. */
	active: () => number;
	lines: () => unknown;
}

/** Brings the line playing into view as it changes, unless `hold` paused it. */
export function createScrollFollow() {
	let heldUntil = 0;
	return {
		/** The viewer moved through the lines another way: a press (like on the scrollbar), keys or focus. */
		hold: () => {
			heldUntil = Date.now() + FOLLOW_PAUSE_MS;
		},
		attach: (root: HTMLElement, watched: Watched) => {
			// Scrolling the list on its own: passive, so the scroll never waits on the page's script.
			const hold = () => {
				heldUntil = Date.now() + FOLLOW_PAUSE_MS;
			};
			for (const type of ["wheel", "touchmove"]) root.addEventListener(type, hold, { passive: true });
			let frame = 0;
			// Once the adapter has marked the line, and unless the viewer moved the view a moment ago.
			const revealSoon = (behavior: Behavior) => {
				cancelAnimationFrame(frame);
				frame = requestAnimationFrame(() => {
					if (Date.now() >= heldUntil) reveal(root, behavior);
				});
			};
			// At first, and for a new list of lines, it jumps there; from line to line, it glides.
			revealSoon("auto");
			let shownActive = watched.active();
			let shownLines = watched.lines();
			let isNewList = false;
			const stopWatching = watched.subscribe(() => {
				if (watched.lines() !== shownLines) isNewList = true;
				shownLines = watched.lines();
				if (watched.active() === shownActive) return;
				shownActive = watched.active();
				revealSoon(isNewList ? "auto" : "smooth");
				isNewList = false;
			});
			return () => {
				for (const type of ["wheel", "touchmove"]) root.removeEventListener(type, hold);
				cancelAnimationFrame(frame);
				stopWatching();
			};
		},
	};
}
