export const budgets = { quick: 50, standard: 400, deep: 2500 } as const;

export const generated = "player.reach > random seed: generated";
const histories = ["floating with rail", "separate siblings", "top row registered before the middle row"];
export const requiredTests = [
	"reserves all 95px for every registration order of the reduced stack",
	"player.reach > fixed seed 42: generated",
	generated,
	"player.reach > calibration: missing floating gap",
	...histories.flatMap((name) => [
		`player.reach > fixed history: ${name}`,
		`player.reach > determinism: fixed history: ${name}`,
	]),
	...[0, 1, 2].map((index) => `player.reach > determinism: generated ${index}`),
];
