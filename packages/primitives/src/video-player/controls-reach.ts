/**
 * How far the controls reach up from the player's bottom edge: their height without their top padding, which only
 * shades the video above the seek bar. Written on the player as `--dvltr-controls-reach`, so the big play button and
 * the caption keep above them however many rows they wrap to, as ui-sdk's parts write their own sizes for CSS.
 */
export const CONTROLS_REACH = "--dvltr-controls-reach";

export function trackControlsReach(controls: HTMLElement, player: () => HTMLElement | null): () => void {
	// Without one (a server, an old browser), the stylesheet's fallbacks apply: big play over the middle, the caption
	// above a single row of controls.
	if (typeof ResizeObserver === "undefined") return () => {};
	// The element written to: the player may let go of it before its controls do.
	let written: HTMLElement | null = null;
	const write = () => {
		const reach = controls.offsetHeight - (Number.parseFloat(getComputedStyle(controls).paddingTop) || 0);
		written = player();
		written?.style.setProperty(CONTROLS_REACH, `${Math.max(0, reach)}px`);
	};
	const observer = new ResizeObserver(write);
	observer.observe(controls);
	return () => {
		observer.disconnect();
		written?.style.removeProperty(CONTROLS_REACH);
	};
}
