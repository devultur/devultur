// Keyboard shortcuts of a focused player: Space plays or pauses, arrows seek and change the volume, F fullscreen,
// M mute, C captions. A key that belongs to a focused control (a slider's arrows, a menu, a button's Space) stays
// with it.

export type Shortcut =
	| { action: "togglePlay" }
	| { action: "seekBy"; seconds: number }
	| { action: "volumeBy"; amount: number }
	| { action: "toggleFullscreen" }
	| { action: "toggleMuted" }
	| { action: "toggleCaptions" };

export const SEEK_STEP_SECONDS = 10;
export const VOLUME_STEP = 0.1;

const OWNS_ITS_KEYS = "input, textarea, select, [contenteditable], [role='slider'], [role='menu'], [role^='menuitem']";

function ownsKey(target: EventTarget | null, key: string): boolean {
	if (!(target instanceof Element)) return false;
	if (target.closest(OWNS_ITS_KEYS)) return true;
	// A focused button acts on Space and Enter itself.
	return (key === " " || key === "Enter") && target.closest("button, [role='button']") !== null;
}

/** The shortcut a keydown asks for, or null when it's none or the key is the focused control's. */
export function shortcutFor(event: KeyboardEvent): Shortcut | null {
	if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return null;
	if (ownsKey(event.target, event.key)) return null;
	switch (event.key) {
		case " ":
		case "k":
		case "K":
			return { action: "togglePlay" };
		case "ArrowLeft":
			return { action: "seekBy", seconds: -SEEK_STEP_SECONDS };
		case "ArrowRight":
			return { action: "seekBy", seconds: SEEK_STEP_SECONDS };
		case "ArrowUp":
			return { action: "volumeBy", amount: VOLUME_STEP };
		case "ArrowDown":
			return { action: "volumeBy", amount: -VOLUME_STEP };
		case "f":
		case "F":
			return { action: "toggleFullscreen" };
		case "m":
		case "M":
			return { action: "toggleMuted" };
		case "c":
		case "C":
			return { action: "toggleCaptions" };
		default:
			return null;
	}
}
