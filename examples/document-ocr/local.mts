import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { PdfOcr } from "../../packages/core/src/documents.ts";

export type Engine = "tesseract" | "paddle";

const script = fileURLToPath(new URL("./engine.py", import.meta.url));

/** An engine in a process of its own per page: it keeps nothing, and stops when the extraction does. */
export function localOcr(engine: Engine): PdfOcr {
	return ({ width, height, grayscale, signal }) =>
		new Promise((resolve, reject) => {
			// Its message could carry what the page says.
			const fail = () => reject(new Error("Local OCR failed"));
			const options = { signal, maxBuffer: 8 * 1024 * 1024, encoding: "utf8" } as const;
			const child = execFile("python", ["-B", script, engine], options, (error, output) => {
				if (error) return fail();
				try {
					resolve(JSON.parse(output));
				} catch {
					fail();
				}
			});
			child.stdin?.on("error", fail);
			child.stdin?.write(`P5\n${width} ${height}\n255\n`);
			child.stdin?.end(grayscale);
		});
}
