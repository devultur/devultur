// Pieces that are one thing: a pot with its handles, the tiles of a floor. The lines can't tell, so a person joins them,
// or a vision model that looks at the numbered drawing.
import type { LineArt } from "./line-art";

export interface ArtElement {
	id: string;
	name: string;
	/** Ids of `LineArt.pieces`. A piece is in one element only. */
	pieces: number[];
	/** The color the thing has in real life, like `#e8c15a` for cheese. `suggestColors` stays near it. */
	color?: string;
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** Every piece in an element: the ones given, and one more for each piece that is in none. */
export function elementsOf(art: Pick<LineArt, "pieces">, elements: readonly ArtElement[] = []): ArtElement[] {
	const known = new Set(art.pieces.map(({ id }) => id));
	const taken = new Set<number>();
	const usedIds = new Set<string>();
	const kept = elements.flatMap((element) => {
		const pieces = element.pieces.filter((piece) => known.has(piece) && !taken.has(piece) && taken.add(piece));
		if (pieces.length === 0 || usedIds.has(element.id)) {
			for (const piece of pieces) taken.delete(piece);
			return [];
		}
		usedIds.add(element.id);
		return [{ ...element, pieces }];
	});
	const alone = art.pieces
		.filter(({ id }) => !taken.has(id))
		.map(({ id }) => ({ id: freeId(`piece-${id}`, usedIds), name: `${id}`, pieces: [id] }));
	return [...kept, ...alone];
}

function freeId(wanted: string, used: Set<string>): string {
	let id = wanted;
	for (let copy = 2; used.has(id); copy++) id = `${wanted}-${copy}`;
	used.add(id);
	return id;
}

/** One element with the pieces of several. It keeps the id, the name and the color of the first one of `ids`. */
export function joinElements(elements: readonly ArtElement[], ids: readonly string[]): ArtElement[] {
	const first = ids.find((id) => elements.some((element) => element.id === id));
	const joined = ids.flatMap((id) => elements.find((element) => element.id === id)?.pieces ?? []);
	return elements.flatMap((element) => {
		if (element.id === first) return [{ ...element, pieces: [...new Set(joined)] }];
		return ids.includes(element.id) ? [] : [element];
	});
}

/** The element at a pixel, or `null` outside the drawing. */
export function elementAt(
	art: Pick<LineArt, "width" | "height" | "map">,
	elements: readonly ArtElement[],
	x: number,
	y: number,
): ArtElement | null {
	const column = Math.floor(x);
	const row = Math.floor(y);
	if (!(column >= 0 && row >= 0 && column < art.width && row < art.height)) return null;
	const piece = art.map[row * art.width + column]!;
	return elements.find(({ pieces }) => pieces.includes(piece)) ?? null;
}

/**
 * What to ask a vision model, next to the image of `numberPieces`. `language` is the one of the names, in English
 * (`"Spanish"`).
 */
export function groupingPrompt(art: Pick<LineArt, "pieces">, language = "English"): string {
	const last = art.pieces.reduce((most, { id }) => Math.max(most, id), 0);
	return `This is a page to color. Each area between its lines has a number, up to ${last}.
Group the numbers into the things that a person would paint with one color: a pot with its handles, all the bricks of a wall, the liquid in a jar. Things that are apart or of another material go in different groups. When the same thing repeats side by side, like tiles or plates, make two groups that alternate.
Answer only with JSON: {"elements":[{"name":"...","pieces":[1,2],"color":"#rrggbb"}]}
- "name": short, in ${language}, and different in each group.
- "pieces": numbers that you can read in the image. Each number goes in one group only.
- "color": only for food, wood, plants, skin, sky and others that people expect in their real color. Leave it out for the rest.`;
}

/**
 * The elements in a model's answer: the JSON, or the text that has it. A model makes mistakes, so numbers that don't
 * exist or are repeated are left out, and the pieces it forgot get an element of their own.
 */
export function readGroups(art: Pick<LineArt, "pieces">, answer: unknown): ArtElement[] {
	const parsed = typeof answer === "string" ? parseAnswer(answer) : answer;
	const groups = Array.isArray(parsed) ? parsed : (parsed as { elements?: unknown } | null)?.elements;
	if (!Array.isArray(groups)) throw new TypeError("The answer has no list of elements");
	const elements = groups.flatMap((group: unknown, index): ArtElement[] => {
		const { name, pieces, color } = (group ?? {}) as Record<string, unknown>;
		if (!Array.isArray(pieces)) return [];
		return [
			{
				id: `element-${index + 1}`,
				name: typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : `${index + 1}`,
				pieces: pieces.map(Number),
				...(typeof color === "string" && HEX_COLOR.test(color) ? { color } : {}),
			},
		];
	});
	return elementsOf(art, elements);
}

function parseAnswer(text: string): unknown {
	// What the model says around it can have brackets too: "I couldn't read [12]".
	const start = text.search(/\{\s*"|\[\s*(\{|\])/);
	const end = start < 0 ? -1 : endOfJson(text, start);
	if (end < 0) throw new TypeError("The answer has no JSON");
	try {
		return JSON.parse(text.slice(start, end));
	} catch (cause) {
		throw new TypeError("The answer's JSON is broken", { cause });
	}
}

/** Where the bracket that opens at `start` closes, or -1. The ones in a name don't count. */
function endOfJson(text: string, start: number): number {
	let depth = 0;
	let isInName = false;
	for (let at = start; at < text.length; at++) {
		const letter = text[at]!;
		if (isInName && letter === "\\") at++;
		else if (letter === '"') isInName = !isInName;
		else if (isInName) continue;
		else if (letter === "{" || letter === "[") depth++;
		else if ((letter === "}" || letter === "]") && --depth === 0) return at + 1;
	}
	return -1;
}
