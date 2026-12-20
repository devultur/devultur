import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, matchesGlob } from "node:path";
import { z } from "zod";
import { fixtures } from "./fixtures";
import { apply } from "./mutation";
import { checks } from "./runner";
import { directory, engines, git, root } from "./workspace";

const names = z.array(z.string().min(1)).min(1);
const schema = z.object({
	id: z.string().regex(/^[a-z]+\.[a-z-]+$/),
	fixtures: names,
	sources: names,
	actions: names,
	observations: names,
	checks: names,
	engines: z.array(z.enum(engines)).min(1),
	limits: names,
	manual: names,
	mutations: z
		.array(
			z.object({
				id: z.string().min(1),
				file: z.string(),
				check: z.string(),
				assertion: z.string().trim().min(1),
				find: z.string().min(1),
				replace: z.string(),
				round: z.number().optional(),
			}),
		)
		.min(1),
});
export type Feature = z.infer<typeof schema>;
const maps = join(directory, "features");
export const features = readdirSync(maps)
	.filter((file) => file.endsWith(".json"))
	.map((file) => {
		const feature = schema.parse(JSON.parse(readFileSync(join(maps, file), "utf8")));
		if (file !== `${feature.id}.json`) throw Error(`Incorrect map name: ${file}`);
		return feature;
	});
export function describe(id: string) {
	const feature = features.find((feature) => feature.id === id);
	if (!feature) throw Error(`Unknown feature: ${id}`);
	return feature;
}
export function audit() {
	const errors: string[] = [];
	const paths = git("ls-files", "-co", "--exclude-standard", "-z", "--", "packages")
		.split("\0")
		.filter((file) => file && existsSync(join(root, file)));
	const reachable = new Set<string>();
	const mutations = new Set<string>();
	const available = new Set([...Object.keys(checks), "oracle"]);
	for (const feature of features) {
		const { id } = feature;
		for (const fixture of feature.fixtures)
			if (!Object.hasOwn(fixtures, fixture)) errors.push(`${id}: unknown fixture ${fixture}`);
		for (const source of feature.sources)
			if (!paths.some((file) => matchesGlob(file, source))) errors.push(`${id}: unmatched source ${source}`);
		for (const check of feature.checks) {
			if (!available.has(check)) errors.push(`${id}: unknown check ${check}`);
			reachable.add(check);
		}
		for (const mutation of feature.mutations) {
			if (mutations.has(mutation.id)) errors.push(`duplicate mutation ${mutation.id}`);
			mutations.add(mutation.id);
			if (!feature.checks.includes(mutation.check)) errors.push(`${id}: unmapped mutation check ${mutation.check}`);
			if (!paths.includes(mutation.file) || !feature.sources.some((source) => matchesGlob(mutation.file, source)))
				errors.push(`${id}: unmapped mutation file ${mutation.file}`);
			else
				try {
					apply(readFileSync(join(root, mutation.file), "utf8"), mutation);
				} catch (error) {
					errors.push(String(error));
				}
		}
	}
	for (const fixture of Object.keys(fixtures))
		if (!features.some((feature) => feature.fixtures.includes(fixture))) errors.push(`Unmapped fixture ${fixture}`);
	for (const check of available) if (!reachable.has(check)) errors.push(`Unreachable check ${check}`);
	for (const file of [
		"wide.webm",
		"classic.webm",
		"portrait.webm",
		"short.vtt",
		"long.vtt",
		"double.vtt",
		"storyboard.vtt",
		"sprite.png",
		"transcript.vtt",
	]) {
		if (!existsSync(join(directory, "app/public", file))) errors.push(`Missing asset ${file}`);
	}
	return {
		status: errors.length ? "fail" : "pass",
		features: features.length,
		fixtures: Object.keys(fixtures).length,
		checks: available.size,
		mutations: mutations.size,
		errors,
	} as const;
}
function changedFiles(base?: string) {
	const from = base ? git("merge-base", "--", "HEAD", base).trim() : "HEAD";
	return [
		...git("diff", "--name-only", "--no-renames", "-z", from, "--").split("\0"),
		...git("ls-files", "-o", "--exclude-standard", "-z").split("\0"),
	].filter(Boolean);
}
const shared = [
	"packages/primitives/src/styles.css",
	"packages/verification/**",
	"packages/react/src/index.ts",
	"packages/react/src/parts/video-player.tsx",
	"packages/primitives/src/video-player/{video-player,api,state}.ts",
];
export function plan(ids: string[], options: { changed?: boolean; base?: string; file?: string | string[] }) {
	const requested = typeof options.file === "string" ? [options.file] : (options.file ?? []);
	const files = [
		...new Set([
			...(options.changed ? changedFiles(options.base) : []),
			...requested.map((file) => file.replace(/^\.\//, "")),
		]),
	];
	const selected = new Set(ids.map((id) => describe(id).id));
	const fallback: string[] = [];
	for (const file of files) {
		const matches = features.filter((feature) => feature.sources.some((source) => matchesGlob(file, source)));
		if (!matches.length || shared.some((source) => matchesGlob(file, source))) fallback.push(file);
		for (const feature of matches) selected.add(feature.id);
	}
	const all = !!fallback.length || (!ids.length && !requested.length && !options.changed);
	return { files, base: options.base, fallback, features: all ? features.map((feature) => feature.id) : [...selected] };
}
