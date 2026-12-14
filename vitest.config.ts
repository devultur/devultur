// Tests run against the packages' source, so `pnpm test` works in a fresh checkout without building first (each
// package's `exports` point at `dist`, which only `pnpm build` creates).
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const source = (path: string) => fileURLToPath(new URL(`./packages/${path}`, import.meta.url));

export default defineConfig({
	resolve: {
		alias: [
			{ find: /^@devultur\/core$/, replacement: source("core/src/index.ts") },
			{ find: /^@devultur\/server$/, replacement: source("server/src/index.ts") },
			{ find: /^@devultur\/primitives$/, replacement: source("primitives/src/index.ts") },
			{ find: /^@devultur\/react$/, replacement: source("react/src/index.ts") },
			{ find: /^@devultur\/react\/video-player$/, replacement: source("react/src/parts/video-player.tsx") },
			{ find: /^@devultur\/react\/transcript$/, replacement: source("react/src/parts/transcript.tsx") },
			{ find: /^@devultur\/react\/upload-zone$/, replacement: source("react/src/parts/upload-zone.tsx") },
			{ find: /^@devultur\/react\/image-cropper$/, replacement: source("react/src/parts/image-cropper.tsx") },
			{ find: /^@devultur\/react\/agent$/, replacement: source("react/src/agent.ts") },
			{ find: /^@devultur\/convex$/, replacement: source("convex/src/index.ts") },
			{ find: /^@devultur\/convex\/react$/, replacement: source("convex/src/react.tsx") },
			{ find: /^@devultur\/convex\/react\/hooks$/, replacement: source("convex/src/react/hooks.ts") },
			{ find: /^@devultur\/convex\/pdfjs$/, replacement: source("convex/src/pdfjs.ts") },
			{ find: /^@devultur\/convex\/locales\/es$/, replacement: source("convex/src/locales/es.ts") },
			{ find: /^@devultur\/convex\/locales\/es-formal$/, replacement: source("convex/src/locales/es-formal.ts") },
			{ find: /^@devultur\/convex\/convex\.config$/, replacement: source("convex/src/component/convex.config.ts") },
		],
	},
});
