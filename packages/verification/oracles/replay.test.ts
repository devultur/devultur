import { expect, it } from "vitest";
import { describe as feature } from "../catalog";
import { oracle } from "./run";

const mutation = feature("player.reach").mutations.find((edit) => edit.id === "single-pass-stack")!;
const campaign = { profile: "deep", seed: 42 } as const;
const path = "24:0:0:0:0:0:0:1:1:3:2:2:3:3:3";

it("blocks a stale replay path even when Vitest reports success", async () => {
	const [result] = await oracle({ ...campaign, path: "0:999" }, mutation);
	expect(result).toMatchObject({ status: "blocked", values: { runsPerSeed: 0 } });
}, 30000);
it("counts the single executed history on both sides of a replay", async () => {
	const [original] = await oracle({ ...campaign, path });
	const [mutant] = await oracle({ ...campaign, path }, mutation);
	expect(original).toMatchObject({ status: "pass", values: { runsPerSeed: 1 } });
	expect(mutant).toMatchObject({
		status: "fail",
		assertion: "reach",
		values: { runsPerSeed: 1, expected: 95, actual: 70 },
	});
}, 30000);
