import { expect, it } from "vitest";
import { recentCounts } from "./recent-counts";

it("forgets the key it counted longest ago", () => {
	const counts = recentCounts(2);
	for (const key of ["a", "b", "a", "c"]) counts.add(key);
	expect(["a", "b", "c"].map(counts.of)).toEqual([2, 0, 1]);
});
