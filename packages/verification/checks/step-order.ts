import { settle } from "../server";
import type { Context } from "./context";

export async function stepOrder({ open, page, verify }: Context, fixture: "stepBox" | "stepFrame") {
	await open(fixture);
	await page.getByRole("button", { name: "Apply both" }).click();
	await settle(page);
	const output = page.locator("output");
	const result = await output.evaluate((node) => ({ ...node.dataset }));
	verify(
		"composed commands",
		result,
		result.result === "true,true" && result.crop === "43,true" && result.events === "43:false,43:true",
	);
	await page.getByRole("button", { name: "Encode" }).click();
	await page.waitForFunction(() => Boolean(document.querySelector("output")?.textContent));
	const first = await output.textContent();
	verify("encoded command row", first, first === "800,480,1,170,255,255");

	await page.getByRole("button", { name: "Substitute" }).click();
	await settle(page);
	const nested = await output.evaluate((node) => ({ ...node.dataset }));
	verify(
		"nested replacement",
		nested,
		nested.result === "true,false" &&
			nested.crop === "80,false" &&
			nested.vertical === "true" &&
			nested.events === "43:false,43:true,40:false,80:false",
	);

	await page.getByRole("button", { name: "Correct", exact: true }).click();
	await settle(page);
	await page.getByRole("button", { name: "Read selection" }).click();
	const corrected = await output.evaluate((node) => ({ ...node.dataset }));
	verify(
		"accepted correction",
		corrected,
		corrected.result === "true,true" &&
			corrected.observed === "35,true" &&
			corrected.crop === "35,true" &&
			corrected.events === "43:false,43:true,40:false,80:false,39:false,35:true",
	);
	await page.getByRole("button", { name: "Encode" }).click();
	await page.waitForFunction(() => Boolean(document.querySelector("output")?.textContent));
	const pixel = await output.textContent();
	verify("accepted correction row", pixel, pixel === "800,480,0,187,102,255");

	await page.getByRole("button", { name: "Decline follow-up" }).click();
	await settle(page);
	const rejected = await output.evaluate((node) => ({ ...node.dataset }));
	verify(
		"declined sibling change",
		rejected,
		rejected.crop === "44,false" && rejected.events?.endsWith("35:true,44:false") === true,
	);
	await page.getByRole("button", { name: "Both siblings" }).click();
	await settle(page);
	const siblings = await output.evaluate((node) => ({ ...node.dataset }));
	verify(
		"sibling composition",
		siblings,
		siblings.crop === "84,true" &&
			siblings.vertical === "true" &&
			siblings.events?.endsWith("36:false,36:true,84:true") === true,
	);

	await open(fixture);
	await page.getByRole("button", { name: "Correct before layout" }).click();
	await settle(page);
	const layout = await output.evaluate((node) => ({ ...node.dataset }));
	verify("layout commit order", layout, layout.events === "49:false,34:false,34:true" && layout.crop === "34,true");
	await page.getByRole("button", { name: "Change zoom limit" }).click();
	await settle(page);
	const limited = await output.evaluate((node) => ({ ...node.dataset }));
	verify("layout zoom limit", limited, limited.width === "500");
	await page.getByRole("button", { name: "Disable in layout" }).click();
	await settle(page);
	const disabled = await output.evaluate((node) => ({ ...node.dataset }));
	verify("disabled layout", disabled, disabled.crop === "32,false" && disabled.events?.endsWith("32:false") === true);

	await open(fixture);
	await page.getByRole("button", { name: "Reject before layout" }).click();
	await settle(page);
	const ignored = await output.evaluate((node) => ({ ...node.dataset }));
	verify("rejected initial step", ignored, ignored.events === "60:true" && ignored.crop === "60,true");

	await open(fixture);
	await page.getByRole("button", { name: "Keep first step" }).click();
	await settle(page);
	const kept = await output.evaluate((node) => ({ ...node.dataset }));
	verify("retained first step", kept, kept.events === "49:false,49:true" && kept.crop === "49,true");

	await open(fixture);
	await page.getByRole("button", { name: "Repeat a step" }).click();
	await settle(page);
	const repeated = await output.evaluate((node) => ({ ...node.dataset }));
	verify(
		"last matching step",
		repeated,
		repeated.events === "49:false,51:false,49:false,49:true" && repeated.crop === "49,true",
	);
	await open(fixture);
	await page.getByRole("button", { name: "Decline layout flip" }).click();
	await settle(page);
	const declined = await output.evaluate((node) => ({ ...node.dataset }));
	verify("declined layout flip", declined, declined.events === "49:false,31:false" && declined.crop === "31,false");

	await open(fixture);
	await page.getByRole("button", { name: "Accept return" }).click();
	await settle(page);
	const returned = await output.evaluate((node) => ({ ...node.dataset }));
	verify("accepted return", returned, returned.events === "49:false,60:false,60:true" && returned.crop === "60,true");
}
