// Keyboard shortcuts of a focused player: Space plays or pauses, arrows seek and change the volume, F fullscreen,
// M mute, C captions. A key that belongs to the focused control stays with it: everything typed in a text field or a
// menu, a slider's arrows and Home/End/Page keys, a button's Space and Enter. Any other key is the player's, so M
// still mutes after a drag on the seek bar left the focus on it.

export type Shortcut =
	| { action: "togglePlay" }
	| { action: "seekBy"; seconds: number }
	| { action: "volumeBy"; amount: number }
	| { action: "toggleFullscreen" }
	| { action: "toggleMuted" }
	| { action: "toggleCaptions" };

export const SEEK_STEP_SECONDS = 10;
export const VOLUME_STEP = 0.1;

const NOT_TYPED_INPUTS = ["range", "checkbox", "radio", "button", "submit", "reset", "color", "file"]
	.map((type) => `[type='${type}']`)
	.join(", ");
// Text fields and menus take every key: typing, and a menu's typeahead.
const OWNS_EVERY_KEY = [
	"textarea",
	"select",
	"[contenteditable]:not([contenteditable='false'])",
	`input:not(${NOT_TYPED_INPUTS})`,
	"[role='menu']",
	"[role^='menuitem']",
	"[role='listbox']",
].join(", ");
const SLIDER = "[role='slider'], input[type='range']";
const SLIDER_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);
const PRESSABLE = "button, [role='button'], summary, input[type='checkbox'], input[type='radio'], input[type='button']";

// Not `instanceof Element`: a player in a frame has its own window's elements.
const isElement = (target: EventTarget | null): target is Element =>
	typeof (target as Element | null)?.closest === "function";

function ownsKey(target: EventTarget | null, key: string): boolean {
	if (!isElement(target)) return false;
	if (target.closest(OWNS_EVERY_KEY)) return true;
	if (SLIDER_KEYS.has(key)) return target.closest(SLIDER) !== null;
	return (key === " " || key === "Enter") && target.closest(PRESSABLE) !== null;
}

/**
 * A toggle's key held down: it acted on the first keydown and its repeats do nothing, while held arrows keep seeking or
 * changing the volume. Its repeats are still the player's, so a held Space never scrolls the page.
 */
export const isHeldToggle = (event: KeyboardEvent) => event.repeat && !SLIDER_KEYS.has(event.key);

/** The shortcut a keydown asks for, or null when it's none or the key is the focused control's. */
export function shortcutFor(event: KeyboardEvent): Shortcut | null {
	if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return null;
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
