// What makes text an amount, and which pieces are of one. Statements put amounts of two columns, or one and the
// description before it, closer than words are elsewhere, so the text itself has to say where one ends.
import type { PdfTextItem } from "./documents";
import { areTwoAmounts } from "./pdf-row-text";

// Shares of the text's height, between a sign, a currency or a group of thousands and the rest of its number.
const NUMBER_GAP = 0.5;
const SIGN_GAP = 0.8;

// With cents or thousands: "12,50", "$ 1.250.000", "(1,250.00)", "12.50 CR". Not "12", "2026" or "12.10.2026".
const AMOUNT =
	/^[^\p{L}\p{N}]*(?:\p{Lu}{1,3}\p{Sc}?\s?)?[^\p{L}\p{N}]*(?:\p{Nd}{1,3}(?:[.,'’\u066c\s]\p{Nd}{3})+(?:[.,\u066b]\p{Nd}{1,2})?|\p{Nd}+[.,\u066b]\p{Nd}{2})[^\p{L}\p{N}]*(?:CR|DB|DR)?$/u;
const NUMBER = /^[^\p{L}\p{N}]*\p{Nd}[\p{Nd}.,'’\s]*[^\p{L}\p{N}]*$/u;
// "1250" and "98000" are two, "12 11 2026" is a date.
const LONG_NUMBER = /^[^\p{L}\p{N}]*\p{Nd}{3,}[\p{Nd}.,'’]*[^\p{L}\p{N}]*$/u;
const SIGN = /^[-+−–(]?\s?(?:\p{Sc}|\p{Lu}{1,3}\p{Sc})?\s?[-+−–(]?$/u;
const CLOSING = /^(?:[-−)]|CR|DB|DR)$/u;
const CURRENCY = /^\p{Lu}{1,3}$/u;
const FIRST_GROUP = /^[^\p{L}\p{N}]*\p{Nd}{1,3}(?:\s\p{Nd}{3})*$/u;
const NEXT_GROUP = /^\p{Nd}{3}(?:[.,\u066b]\p{Nd}{1,2})?[^\p{L}\p{N}]*$/u;

export const isAmount = (text: string) => AMOUNT.test(text);
export const isNumber = (text: string) => NUMBER.test(text) || AMOUNT.test(text);

/** Whether two pieces are of one number: "-" and "12,50", "12" and "345,67", "12,50" and "CR". The gap is in heights. */
export function areOneNumber(before: string, next: string, gap: number): boolean {
	if (gap <= NUMBER_GAP && FIRST_GROUP.test(before) && NEXT_GROUP.test(next)) return true;
	if (gap > SIGN_GAP) return false;
	return (SIGN.test(before) && isNumber(next)) || (isNumber(before) && CLOSING.test(next));
}

export const areTwoNumbers = (before: string, next: string) =>
	areTwoAmounts(before.replace(/\s/g, ""), next) || (LONG_NUMBER.test(before) && LONG_NUMBER.test(next));

/** The numbers a text ends in, apart from each other and from what's before them. */
function partsOf(text: string): string[] {
	const parts: string[] = [];
	for (const word of text.trim().split(/\s+/)) {
		const last = parts.at(-1);
		if (last !== undefined && areOneNumber(last, word, 0)) parts[parts.length - 1] = `${last} ${word}`;
		else parts.push(word);
	}
	let first = parts.length;
	for (let index = parts.length - 1; index > 0; index--) {
		const [before = "", part = ""] = [parts[index - 1], parts[index]];
		if (!areTwoNumbers(before, part) && (!isAmount(part) || CURRENCY.test(before))) break;
		first = index;
	}
	return [parts.slice(0, first).join(" "), ...parts.slice(first)];
}

/** About how wide text is in most fonts, in ems. */
function widthOf(text: string): number {
	let width = 0;
	for (const character of text) width += /[\p{Nd}\p{L}]/u.test(character) ? 0.55 : 0.28;
	return width;
}

/** A part of an item, by where its text is in it. */
export interface Part {
	text: string;
	/** Shares of the item's width. */
	from: number;
	to: number;
}

/** PDF.js gives as one text what is drawn less than 0.6 ems apart, and some OCR engines give whole lines. */
export function splitNumbers({ text, direction }: PdfTextItem): Part[] {
	const texts = direction === "ltr" && /\s\S*\p{Nd}/u.test(text) ? partsOf(text) : [text];
	const total = widthOf(texts.join(" "));
	let from = 0;
	return texts.map((part) => {
		const width = widthOf(part) / total;
		const placed = { text: part, from, to: texts.length === 1 ? 1 : from + width };
		from += width + widthOf(" ") / total;
		return placed;
	});
}
