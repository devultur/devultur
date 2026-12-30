// Colors for a whole drawing out of the inks a person has: near a harmony, apart from their neighbors, and around the
// ones already chosen. Distances are in OKLab, where equal steps look equal.
import type { LineArt } from "./line-art";
import type { ArtElement } from "./line-art-elements";

/** A marker, a pencil or a paint. `hex` is how it looks on paper. */
export interface Ink {
	/** Its own: two inks with the same `id` are the same one. */
	id: string;
	hex: string;
}
/** `analogous` stays around one hue, and the others add the ones opposite or at even steps. */
export type ColorHarmony = "analogous" | "complementary" | "triadic" | "split";

type LockedInks = Readonly<Record<string, string | Pick<Ink, "id"> | undefined>>;

export interface SuggestColorsOptions<Item extends Ink = Ink> {
	inks: readonly Item[];
	/** The inks that stay, by element: their ids, or what `suggestColors` gave. The rest is chosen around them. */
	locked?: LockedInks;
	harmony?: ColorHarmony;
	/** Keeps each element with a `color` near it. True by default. */
	keepRealColors?: boolean;
	/** The most inks to use, counting the locked ones. */
	maxInks?: number;
	/** From 0 to 1, like `Math.random`: with the same numbers, the same colors. */
	random?: () => number;
}

type Lab = readonly [light: number, green: number, blue: number];
interface KnownInk extends Ink {
	/** Its place in `inks`. */
	index: number;
	lab: Lab;
	hue: number;
	chroma: number;
}
interface Candidate {
	ink: KnownInk;
	/** How far it is from what the element wanted. */
	miss: number;
	/** What each step away costs. */
	weight: number;
}

const HARMONY_STEPS: Record<ColorHarmony, readonly number[]> = {
	analogous: [0, 0, 28, -28, 50],
	complementary: [0, 0, 180, 18, 195],
	triadic: [0, 0, 120, 240],
	split: [0, 0, 150, 210],
};
/** Two neighbors closer than this look the same. */
const MIN_CONTRAST = 0.13;
/** A green wall is one more idea, and a green pizza is a mistake: food would rather look like the plate under it. */
const REAL_COLOR_WEIGHT = 12;

export function hexToRgb(hex: string): [number, number, number] {
	if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new RangeError(`A color is like #d4bda5, not ${hex}`);
	const value = Number.parseInt(hex.slice(1), 16);
	return [value >> 16, (value >> 8) & 255, value & 255];
}

function labOf(hex: string): Lab {
	const [red, green, blue] = hexToRgb(hex).map((value) => {
		const part = value / 255;
		return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
	const long = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
	const medium = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
	const short = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
	return [
		0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short,
		1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short,
		0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short,
	];
}

const distance = (one: Lab, other: Lab) => Math.hypot((one[0] - other[0]) * 0.8, one[1] - other[1], one[2] - other[2]);
const hueOf = (lab: Lab) => (Math.atan2(lab[2], lab[1]) * 180) / Math.PI;
const chromaOf = (lab: Lab) => Math.hypot(lab[1], lab[2]);

/**
 * One of the inks for each element, by its id: `paintLineArt` takes it as it is. Call it again for another variant, with
 * `locked` for the colors that the person already likes.
 */
export function suggestColors<Item extends Ink>(
	art: Pick<LineArt, "pieces">,
	elements: readonly ArtElement[],
	options: SuggestColorsOptions<Item>,
): Record<string, Item> {
	const inks = options.inks.map(({ id, hex }, index): KnownInk => {
		const lab = labOf(hex);
		return { id, hex, index, lab, hue: hueOf(lab), chroma: chromaOf(lab) };
	});
	if (inks.length === 0) throw new RangeError("It needs at least one ink");
	const random = options.random ?? Math.random;
	const locked = elements.map(({ id }) => lockedInk(id, options.locked ?? {}, inks));
	const hues = huesAround(locked, options.harmony ?? "complementary", random);
	const wanted = elements.map((element, index) => {
		const ink = locked[index];
		if (ink) return [{ ink, miss: 0, weight: 1 }];
		const share = areaShare(art, element);
		return Array.from({ length: 7 }, () => {
			const real = options.keepRealColors !== false && element.color ? labOf(element.color) : null;
			const target = real ? near(real, random) : targetFor(share, hues, random);
			return { ...closest(inks, target), weight: real ? REAL_COLOR_WEIGHT : 1 };
		});
	});
	const beside = neighborsOf(art, elements);
	const chosen = settle(wanted, beside, locked);
	const few = options.maxInks ? limitInks(chosen, beside, locked, options.maxInks) : chosen;
	return Object.fromEntries(elements.map(({ id }, index) => [id, options.inks[few[index]!.ink.index]!]));
}

function lockedInk(element: string, locked: LockedInks, inks: readonly KnownInk[]): KnownInk | null {
	const wanted = Object.hasOwn(locked, element) ? locked[element] : undefined;
	if (wanted === undefined) return null;
	const id = typeof wanted === "string" ? wanted : wanted.id;
	const ink = inks.find((known) => known.id === id);
	if (!ink) throw new RangeError(`There's no ink ${id}, locked in ${element}`);
	return ink;
}

/** The hues of a variant: a harmony that starts in one of the locked colors, and all of these. */
function huesAround(locked: readonly (KnownInk | null)[], harmony: ColorHarmony, random: () => number): number[] {
	const strong = locked.flatMap((ink) => (ink && ink.chroma > 0.04 ? [ink.hue] : []));
	const base = strong.length ? pick(strong, random) : random() * 360;
	return [...HARMONY_STEPS[harmony].map((step) => base + step), ...strong];
}

const pick = <Item>(items: readonly Item[], random: () => number): Item =>
	items[Math.min(items.length - 1, Math.floor(random() * items.length))]!;
const between = (from: number, to: number, random: () => number) => from + random() * (to - from);

/** A wall wants a light and quiet color, and a small thing can shout. */
function targetFor(share: number, hues: readonly number[], random: () => number): Lab {
	const smallness = 1 - Math.min(1, share / 0.12);
	const light = between(0.93 - 0.27 * smallness, 0.97 - 0.12 * smallness, random);
	const chroma = between(0.025 + 0.055 * smallness, 0.05 + 0.095 * smallness, random);
	const hue = ((pick(hues, random) + between(-9, 9, random)) * Math.PI) / 180;
	return [light, chroma * Math.cos(hue), chroma * Math.sin(hue)];
}

const near = ([light, green, blue]: Lab, random: () => number): Lab => [
	light + between(-0.04, 0.04, random),
	green + between(-0.015, 0.015, random),
	blue + between(-0.015, 0.015, random),
];

function closest(inks: readonly KnownInk[], target: Lab): Omit<Candidate, "weight"> {
	return inks
		.map((ink) => ({ ink, miss: distance(ink.lab, target) }))
		.reduce((best, candidate) => (candidate.miss < best.miss ? candidate : best));
}

function areaShare(art: Pick<LineArt, "pieces">, element: ArtElement): number {
	const areas = new Map(art.pieces.map(({ id, area }) => [id, area]));
	const whole = art.pieces.reduce((sum, { area }) => sum + area, 0);
	return element.pieces.reduce((sum, piece) => sum + (areas.get(piece) ?? 0), 0) / Math.max(1, whole);
}

function neighborsOf(art: Pick<LineArt, "pieces">, elements: readonly ArtElement[]): number[][] {
	const elementOf = new Map(elements.flatMap(({ pieces }, index) => pieces.map((piece) => [piece, index] as const)));
	const beside = elements.map(() => new Set<number>());
	for (const { id, neighbors } of art.pieces) {
		const own = elementOf.get(id);
		if (own === undefined) continue;
		for (const neighbor of neighbors) {
			const other = elementOf.get(neighbor);
			if (other !== undefined && other !== own) beside[own]!.add(other);
		}
	}
	return beside.map((others) => [...others]);
}

function costOf(candidate: Candidate, index: number, chosen: readonly Candidate[], beside: readonly number[][]) {
	const clash = beside[index]!.reduce(
		(sum, other) => sum + Math.max(0, MIN_CONTRAST - distance(candidate.ink.lab, chosen[other]!.ink.lab)),
		0,
	);
	// The same ink in several places holds a drawing together.
	const isRepeated = chosen.some((other, at) => at !== index && other.ink === candidate.ink);
	return candidate.miss * candidate.weight * 3 + clash * 5 - (isRepeated ? 0.05 : 0);
}

/** Each element takes its best candidate next to what the others have, until nobody changes. */
function settle(
	wanted: readonly (readonly Candidate[])[],
	beside: readonly number[][],
	locked: readonly unknown[],
): Candidate[] {
	const chosen = wanted.map((candidates) => candidates[0]!);
	for (let round = 0, isMoving = true; isMoving && round < 12; round++) {
		isMoving = false;
		wanted.forEach((candidates, index) => {
			if (locked[index]) return;
			const best = candidates.reduce((one, other) =>
				costOf(other, index, chosen, beside) < costOf(one, index, chosen, beside) ? other : one,
			);
			if (best.ink !== chosen[index]!.ink) isMoving = true;
			chosen[index] = best;
		});
	}
	return chosen;
}

/** Drops the inks that cost the least to replace, until there are `maxInks`. The locked ones stay. */
function limitInks(
	chosen: readonly Candidate[],
	beside: readonly number[][],
	locked: readonly unknown[],
	maxInks: number,
): Candidate[] {
	const current = [...chosen];
	const kept = new Set(chosen.filter((_, index) => locked[index]).map(({ ink }) => ink));
	const used = () => [...new Set(current.map(({ ink }) => ink))];
	for (let inks = used(); inks.length > Math.max(1, maxInks) && inks.some((ink) => !kept.has(ink)); inks = used()) {
		const swaps = inks
			.filter((ink) => !kept.has(ink))
			.map((ink) => swapFor(ink, inks, current, beside))
			.sort((one, other) => one.cost - other.cost);
		for (const [index, candidate] of swaps[0]!.changes) current[index] = candidate;
	}
	return current;
}

/** What each element with an ink would take instead, and how much worse it'd be. */
function swapFor(
	gone: KnownInk,
	inks: readonly KnownInk[],
	current: readonly Candidate[],
	beside: readonly number[][],
): { cost: number; changes: [number, Candidate][] } {
	const others = inks.filter((ink) => ink !== gone);
	let cost = 0;
	const changes = current.flatMap((candidate, index): [number, Candidate][] => {
		if (candidate.ink !== gone) return [];
		const best = others
			.map((ink) => ({ ...candidate, ink, miss: candidate.miss + distance(ink.lab, gone.lab) }))
			.reduce((one, other) =>
				costOf(other, index, current, beside) < costOf(one, index, current, beside) ? other : one,
			);
		cost += costOf(best, index, current, beside) - costOf(candidate, index, current, beside);
		return [[index, best]];
	});
	return { cost, changes };
}
