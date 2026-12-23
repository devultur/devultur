// What makes text an amount, and the words of a text that ends in numbers. Statements put amounts of two columns, or one
// and the description before it, closer than words are elsewhere, so the text itself has to say where one may end.
import type { PdfTextItem } from "./documents";

// No number is this long, and the expressions below would take long to refuse one that is.
const LONGEST = 48;
const matches = (expression: RegExp) => (text: string) => text.length <= LONGEST && expression.test(text);

/** With cents or thousands: "12,50", "$ 1.250.000", "(1,250.00)", "12.50 CR". Not "12", "2026" or "12.10.2026". */
export const isAmount = matches(
	/^[^\p{L}\p{N}]*(?:\p{Lu}{1,3}\p{Sc}?\s?)?[^\p{L}\p{N}]*(?:\p{Nd}{1,3}(?:[.,'’\u066c\s]\p{Nd}{3})+(?:[.,\u066b]\p{Nd}{1,2})?|\p{Nd}+[.,\u066b]\p{Nd}{2})[^\p{L}\p{N}]*(?:CR|DB|DR|USD|EUR|COP|MXN|ARS|BRL|CLP|PEN|UYU|PYG|BOB|VES|CRC|GTQ|HNL|NIO|DOP|GBP|CHF|CAD|AUD|NZD|JPY|CNY|INR|SEK|NOK|DKK|PLN)?$/u,
);
const isPlainNumber = matches(/^[^\p{L}\p{N}]*\p{Nd}[\p{Nd}.,'’\s]*[^\p{L}\p{N}]*$/u);
export const isNumber = (text: string) => isPlainNumber(text) || isAmount(text);
/** "1250" and "98000" are two numbers, "12 11 2026" is a date. */
export const isLongNumber = matches(/^[^\p{L}\p{N}]*\p{Nd}{3,}[\p{Nd}.,'’]*[^\p{L}\p{N}]*$/u);

export const isDash = matches(/^[-+−–]$/u);
/** What goes with a number, more often before it. Codes are listed: any other three letters may end a description. */
export const isOpening = matches(
	/^(?:\(|[-+−–(]?(?:\p{Lu}{0,3}\p{Sc})[-+−–]?|USD|EUR|COP|MXN|ARS|BRL|CLP|PEN|UYU|PYG|BOB|VES|CRC|GTQ|HNL|NIO|DOP|GBP|CHF|CAD|AUD|NZD|JPY|CNY|INR|SEK|NOK|DKK|PLN)$/u,
);
/** What only goes after one. */
export const isClosing = matches(/^(?:\)|CR|DB|DR)$/u);

/** "12", "$ 12" and "1 250", which "345,67" may go on with. */
export const isFirstGroups = matches(/^(?:\p{Lu}{1,3})?[^\p{L}\p{N}]*\p{Nd}{1,3}(?:\s\p{Nd}{3})*$/u);
/** The same as OCR may read it, with a space lost: "1147" and "216,37". */
export const isFirstGroupsOfOcr = matches(/^(?:\p{Lu}{1,3})?[^\p{L}\p{N}]*\p{Nd}{1,9}(?:\s\p{Nd}{3})*$/u);
export const isNextGroup = matches(/^\p{Nd}{3}(?:[.,\u066b]\p{Nd}{1,2})?[^\p{L}\p{N}]*$/u);
/** "1.250,00", which says that a page doesn't use a space there. */
export const isMarkedAmount = matches(
	/^[^\p{L}\p{N}]*\p{Nd}{1,3}(?:[.,'’\u066c]\p{Nd}{3})+[.,\u066b]\p{Nd}{2}[^\p{L}\p{N}]*$/u,
);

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

const mayBeOfNumber = (word: string) => isNumber(word) || isDash(word) || isOpening(word) || isClosing(word);

/**
 * The words of the numbers a text ends in, after the rest of it as one. PDF.js gives as one text what is drawn less than
 * 0.6 ems apart, and some OCR engines give whole lines.
 */
export function wordsOf({ text, direction }: PdfTextItem): Part[] {
	const whole = [{ text, from: 0, to: 1 }];
	if (direction !== "ltr") return whole;
	const words = text.trim().split(/\s+/);
	let first = words.length;
	while (first > 0 && mayBeOfNumber(words[first - 1] ?? "")) first--;
	const texts = [words.slice(0, first).join(" "), ...words.slice(first)].filter(Boolean);
	if (texts.length < 2) return whole;
	const space = widthOf(" ");
	const total = widthOf(texts.join(" "));
	let from = 0;
	return texts.map((part, index) => {
		const to = index === texts.length - 1 ? 1 : from + widthOf(part) / total;
		const placed = { text: part, from, to };
		from = to + space / total;
		return placed;
	});
}
