import { settle } from "../server";
import type { Context } from "./context";

const square = "100:60:480:480:false";
const flipped = "420:60:480:480:true";
const zoomed = "173:133:333:333:false";
const first = `imperative:${square}`;
const expectations = {
	zoom: [zoomed, `${first},imperative:${zoomed}`],
	flush: [flipped, `${first},flip-press:${flipped}`],
	ignore: ["100:60:800:480:false", ""],
	first: [square, first],
	sibling: [flipped, `${first},imperative:${flipped}`],
} as const;
export async function stepBatch({ page, verify, open }: Context) {
	await open("stepBatch");
	for (const [kind, [crop, events]] of Object.entries(expectations)) {
		await page.getByRole("button", { name: kind, exact: true }).click();
		await settle(page);
		const result = await page
			.locator(`[data-batch="${kind}"]`)
			.evaluate((el) => ({ crop: el.getAttribute("data-crop"), events: el.textContent }));
		verify(`batch ${kind}`, result, result.crop === crop && result.events === events);
	}
}
