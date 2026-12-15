import { join } from "node:path";
import type { Plugin } from "vite";
import { root } from "./workspace";

export interface Mutation {
	id: string;
	check: string;
	assertion: string;
	file: string;
	find: string;
	replace: string;
	round?: number;
}
export function apply(code: string, mutation: Mutation) {
	const { find, replace, id } = mutation;
	if (!find || find === replace || code.split(find).length !== 2)
		throw Error(`${id} requires exactly one match in ${mutation.file}`);
	return code.replace(find, () => replace);
}
export function mutationPlugin(mutation?: Mutation) {
	let isApplied = false;
	const plugin: Plugin = {
		name: "media-challenge",
		enforce: "pre",
		transform(code, id) {
			if (!mutation || id.split("?")[0] !== join(root, mutation.file)) return;
			const modified = apply(code, mutation);
			isApplied = true;
			return { code: modified, map: null };
		},
	};
	return { plugin, isApplied: () => isApplied };
}
