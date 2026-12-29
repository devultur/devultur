import { describe, expect, it } from "vitest";
import {
	type ArtElement,
	elementAt,
	elementsOf,
	groupingPrompt,
	joinElements,
	numberPieces,
	paintLineArt,
	readGroups,
	readLineArt,
	suggestColors,
} from "./line-art";
import { hexToRgb } from "./line-art-colors";
import { box, exported, polyline, sheet } from "./line-art-drawing";

/** Six tiles in a frame, two rows of three. Without the paper around them. */
const tiles = (() => {
	const plane = sheet();
	for (let row = 0; row < 2; row++) {
		for (let column = 0; column < 3; column++) {
			polyline(plane, box(20 + column * 220, 20 + row * 230, 240 + column * 220, 250 + row * 230));
		}
	}
	return readLineArt(exported(plane));
})();
const INKS = Array.from({ length: 48 }, (_, index) => {
	const part = (phase: number) =>
		Math.round((index % 2 ? 215 : 150) + 40 * Math.cos((index / 48) * 2 * Math.PI + phase))
			.toString(16)
			.padStart(2, "0");
	return { id: `M${index}`, hex: `#${part(0)}${part(2.09)}${part(4.19)}` };
});
/** The same numbers each time. */
const numbers = (seed: number) => {
	// Near seeds would start with near numbers.
	let last = seed * 48_271_009;
	return () => {
		last = (last * 16_807) % 2_147_483_647;
		return last / 2_147_483_647;
	};
};

describe("elements", () => {
	it("starts with one for each piece, and joins them", () => {
		const elements = elementsOf(tiles);
		expect(elements).toHaveLength(6);
		const [first, second] = elements as [ArtElement, ArtElement];
		const joined = joinElements(elements, [second.id, first.id, "nothing"]);
		expect(joined).toHaveLength(5);
		expect(joined.find(({ id }) => id === second.id)?.pieces).toEqual([...second.pieces, ...first.pieces]);
		const { x, y } = tiles.pieces[0]?.center ?? { x: 0, y: 0 };
		expect(elementAt(tiles, joined, x, y)?.id).toBe(second.id);
		expect(elementAt(tiles, joined, 0, 0)).toBeNull();
	});

	it("joins with the first one that exists, and loses no piece", () => {
		const elements = elementsOf(tiles);
		const [first, second] = elements as [ArtElement, ArtElement];
		const joined = joinElements(elements, ["nothing", second.id, first.id]);
		expect(joined.find(({ id }) => id === second.id)?.pieces).toEqual([...second.pieces, ...first.pieces]);
		expect(joined.flatMap(({ pieces }) => pieces)).toHaveLength(6);
		expect(joinElements(elements, ["nothing"])).toEqual(elements);
	});

	it("puts each piece in one element, and none is lost", () => {
		const elements = elementsOf(tiles, [
			{ id: "a", name: "A", pieces: [1, 2, 99] },
			{ id: "b", name: "B", pieces: [2, 3, 3] },
			{ id: "a", name: "Again", pieces: [4] },
			{ id: "piece-5", name: "Six", pieces: [6] },
		]);
		expect(elements.flatMap(({ pieces }) => pieces).sort()).toEqual([1, 2, 3, 4, 5, 6]);
		expect(new Set(elements.map(({ id }) => id)).size).toBe(elements.length);
		expect(elements[1]).toEqual({ id: "b", name: "B", pieces: [3] });
	});

	it("reads what a model answers, with its mistakes", () => {
		const answer = `Sure! \`\`\`json
{"elements":[{"name":" Floor ","pieces":[1,"2",50],"color":"#AA8866"},{"name":7,"pieces":[2,3],"color":"brown"},{"name":"No pieces"},null]}
\`\`\``;
		const elements = readGroups(tiles, answer);
		expect(elements.slice(0, 2)).toEqual([
			{ id: "element-1", name: "Floor", pieces: [1, 2], color: "#AA8866" },
			{ id: "element-2", name: "2", pieces: [3] },
		]);
		expect(elements).toHaveLength(5);
		expect(readGroups(tiles, [{ name: "All", pieces: [1, 2, 3, 4, 5, 6] }])).toHaveLength(1);
		for (const wrong of ["I can't", "{broken}", null, {}, 3]) expect(() => readGroups(tiles, wrong)).toThrow(TypeError);
	});

	it.each([
		'I couldn\'t read [12] or {this}. {"elements":[{"name":"All [new] \\"}\\"","pieces":[1,2,3,4,5,6]}]} Is it OK [yes/no]?',
		'[{"name":"All [new] \\"}\\"","pieces":[1,2,3,4,5,6]}] and nothing in [7].',
		'{"note":"[ok]","elements":[{"name":"All [new] \\"}\\"","pieces":[1,2,3,4,5,6]}]}',
	])("finds the JSON between other brackets: %s", (answer) => {
		expect(readGroups(tiles, answer)).toEqual([{ id: "element-1", name: 'All [new] "}"', pieces: [1, 2, 3, 4, 5, 6] }]);
	});

	it("doesn't take an empty list before the answer for the answer", () => {
		const answer = 'Unreadable: []. {"elements":[{"name":"All","pieces":[1,2,3,4,5,6]}]}';
		expect(readGroups(tiles, answer)).toHaveLength(1);
		expect(readGroups(tiles, '{"elements":[]}')).toHaveLength(6);
	});

	it("asks for the numbers that the image shows", () => {
		expect(groupingPrompt(tiles, "Spanish")).toMatch(/up to 6\.[\s\S]*in Spanish/);
		const image = numberPieces(tiles, { scale: 2 });
		// The type that `new ImageData` takes.
		expect(image.data satisfies Uint8ClampedArray<ArrayBuffer>).toBeInstanceOf(Uint8ClampedArray);
		expect([image.width, image.height]).toEqual([tiles.width * 2, tiles.height * 2]);
		// Something is written in the middle of each piece.
		for (const { center } of tiles.pieces) {
			let isWritten = false;
			for (let y = -12; y <= 12; y++) {
				for (let x = -12; x <= 12; x++) {
					const at = ((center.y * 2 + y) * image.width + center.x * 2 + x) * 4;
					if (image.data[at] === 190 && image.data[at + 1] === 0) isWritten = true;
				}
			}
			expect(isWritten).toBe(true);
		}
	});
});

describe("paintLineArt", () => {
	it("paints under the lines, white where there's no color and nothing outside", () => {
		const elements = elementsOf(tiles);
		const first = elements[0] as ArtElement;
		const image = paintLineArt(tiles, elements, { [first.id]: "#ff8000" });
		const colorAt = ({ x, y }: { x: number; y: number }) => {
			const at = (y * image.width + x) * 4;
			return [...image.data.subarray(at, at + 4)];
		};
		expect(colorAt(tiles.pieces[0]!.center)).toEqual([255, 128, 0, 255]);
		expect(colorAt(tiles.pieces[1]!.center)).toEqual([255, 255, 255, 255]);
		expect(colorAt({ x: 0, y: 0 })).toEqual([0, 0, 0, 0]);
		const inked = tiles.ink.indexOf(255);
		expect([...image.data.subarray(inked * 4, inked * 4 + 3)]).toEqual([0, 0, 0]);
		expect(() => paintLineArt(tiles, elements, { [first.id]: "red" })).toThrow(RangeError);
	});
});

describe("suggestColors", () => {
	const elements = elementsOf(tiles);
	const ids = elements.map(({ id }) => id);

	it("gives each element an ink, and other ones the next time", () => {
		const variants = [1, 2, 3].map((seed) => suggestColors(tiles, elements, { inks: INKS, random: numbers(seed) }));
		for (const variant of variants) {
			expect(Object.keys(variant)).toEqual(ids);
			for (const ink of Object.values(variant)) expect(INKS).toContain(ink);
		}
		expect(new Set(variants.map((variant) => JSON.stringify(variant))).size).toBe(3);
		expect(suggestColors(tiles, elements, { inks: INKS, random: numbers(1) })).toEqual(variants[0]);
	});

	it("keeps the locked ones, also with few inks", () => {
		const locked = { [ids[0]!]: "M7", [ids[3]!]: "M20" };
		for (let seed = 1; seed < 20; seed++) {
			const colors = suggestColors(tiles, elements, { inks: INKS, locked, maxInks: 3, random: numbers(seed) });
			for (const [id, ink] of Object.entries(locked)) expect(colors[id]?.id).toBe(ink);
			expect(new Set(Object.values(colors)).size).toBeLessThanOrEqual(3);
		}
		// What it gave can be locked as it is.
		const [first] = [suggestColors(tiles, elements, { inks: INKS })[ids[0]!]!];
		expect(suggestColors(tiles, elements, { inks: INKS, locked: { [ids[0]!]: first } })[ids[0]!]).toBe(first);
		// It can't use less than what's locked.
		const one = suggestColors(tiles, elements, { inks: INKS, locked, maxInks: 1 });
		expect(new Set(Object.values(one).map(({ id }) => id))).toEqual(new Set(["M7", "M20"]));
	});

	it("rarely gives two neighbors the same ink", () => {
		let same = 0;
		for (let seed = 1; seed <= 50; seed++) {
			const colors = suggestColors(tiles, elements, { inks: INKS, random: numbers(seed) });
			for (const { id, neighbors } of tiles.pieces) {
				for (const other of neighbors) if (other > id && colors[ids[id - 1]!] === colors[ids[other - 1]!]) same++;
			}
		}
		// 50 variants with 7 borders each.
		expect(same).toBeLessThan(15);
	});

	it("keeps the sea blue, unless told otherwise", () => {
		const inks = [
			{ id: "cream", hex: "#f4ead8" },
			{ id: "blue", hex: "#5a7de8" },
			{ id: "pink", hex: "#e85aa0" },
		];
		const sea = [{ id: "sea", name: "Sea", pieces: [1, 2, 3, 4, 5, 6], color: "#5c7be0" }];
		const inksOf = (keepRealColors: boolean) =>
			new Set(
				Array.from(
					{ length: 30 },
					(_, seed) => suggestColors(tiles, sea, { inks, keepRealColors, random: numbers(seed + 1) }).sea?.id,
				),
			);
		expect(inksOf(true)).toEqual(new Set(["blue"]));
		// It fills the page, and without its color it's a background like any other.
		expect(inksOf(false)).toEqual(new Set(["cream"]));
	});

	it("doesn't paint the cheese green to save an ink", () => {
		const [cheese, ...others] = elements as [ArtElement, ...ArtElement[]];
		const inks = [...INKS, { id: "yellow", hex: "#eac45c" }];
		const real = [{ ...cheese, color: "#eac45c" }, ...others];
		for (let seed = 1; seed <= 40; seed++) {
			const colors = suggestColors(tiles, real, { inks, maxInks: 3, random: numbers(seed) });
			const [red, green, blue] = hexToRgb(colors[cheese.id]?.hex ?? "");
			expect(Math.min(red, green) - blue).toBeGreaterThan(20);
		}
	});

	it("gives inks that can be painted as they are, with what the app added to them", () => {
		const inks = INKS.map((ink, index) => ({ ...ink, name: `Marker ${index}` }));
		const colors = suggestColors(tiles, elements, { inks, random: numbers(1) });
		expect(colors[ids[0]!]?.name).toMatch(/^Marker /);
		const hexes = Object.fromEntries(Object.entries(colors).map(([id, { hex }]) => [id, hex]));
		const [byInk, byHex] = [colors, hexes].map((chosen) => paintLineArt(tiles, elements, chosen).data);
		// Comparing millions of bytes one by one takes long.
		expect(byInk!.every((value, at) => value === byHex![at])).toBe(true);
	});

	it("says what is wrong", () => {
		expect(() => suggestColors(tiles, elements, { inks: [] })).toThrow("at least one ink");
		expect(() => suggestColors(tiles, elements, { inks: INKS, locked: { [ids[0]!]: "X" } })).toThrow("no ink X");
		expect(() => suggestColors(tiles, elements, { inks: [{ id: "a", hex: "red" }] })).toThrow(RangeError);
	});
});
