import type { FrameLocator, Page } from "playwright";
import type { Fixture } from "../fixtures";
import { slot } from "../server";
import type { Engine, Profile } from "../workspace";
export interface Context {
	page: Page;
	engine: Engine;
	profile: Profile;
	open: (fixture?: Fixture, width?: number) => Promise<void>;
	verify: (name: string, values: unknown, isValid: boolean) => void;
}
export type Check = {
	run: (context: Context) => Promise<void>;
	media?: boolean;
	touch?: boolean;
	deep?: boolean;
	withoutPolling?: boolean;
};
export const near = (actual: number, expected: number, tolerance = 1.5) => Math.abs(actual - expected) <= tolerance;
export const box = async (page: Page | FrameLocator, name: string) =>
	page
		.locator(slot(name))
		.first()
		.evaluate((element) => element.getBoundingClientRect().toJSON() as DOMRect);
export async function showCaption(page: Page) {
	await page.evaluate(() => window.player.setCaption("es"));
	await page.locator(slot("caption")).waitFor();
}
