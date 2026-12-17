import { defineConfig } from "vitest/config";
import { type Mutation, mutationPlugin } from "../mutation";

const mutation: Mutation | undefined = process.env.MEDIA_EDIT ? JSON.parse(process.env.MEDIA_EDIT) : undefined;
export default defineConfig({
	cacheDir: process.env.MEDIA_CACHE,
	plugins: [mutationPlugin(mutation).plugin],
	test: { runner: "./oracles/runner.ts", maxWorkers: 1, include: ["oracles/reach.test.ts"] },
});
