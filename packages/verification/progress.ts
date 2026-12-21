import { mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { message, newId, paths, type Result, runs, type Status, writeReport } from "./workspace";

type Stage = { name: string; count: number };
const escapeHtml = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function dashboard(label: string) {
	const run = newId();
	const file = paths(run).report.replace(/\.json$/, ".html");
	const start = Date.now();
	let stages: Stage[] = [];
	let current = "Preparing checks";
	let snapshot: () => readonly Result[] = () => [];
	let warned = false;
	let announced = false;

	function render(status?: Status | "interrupted", error?: string) {
		const results = snapshot();
		const total = stages.reduce((sum, stage) => sum + stage.count, 0);
		const completed = results.filter((item) => item.feature !== "verification" && item.feature !== "workspace").length;
		const caught = results.filter((item) => item.mutation && item.status === "pass").length;
		const survived = results.filter((item) => item.mutation && item.reason?.startsWith("Survived:")).length;
		const failed = results.filter((item) => item.status !== "pass");
		const elapsed = Math.floor((Date.now() - start) / 1000);
		let remaining = completed;
		const rows = stages
			.map(({ name, count }) => {
				const done = Math.min(remaining, count);
				remaining -= done;
				return `<li><span>${escapeHtml(name)}</span><b>${done} / ${count}</b></li>`;
			})
			.join("");
		const issues = failed
			.map(
				(item) =>
					`<li><b>${escapeHtml([item.status, item.engine, item.feature, item.check, item.mutation].filter(Boolean).join(" · "))}</b> ${escapeHtml(item.reason ?? item.status)}</li>`,
			)
			.join("");
		const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">

<title>${completed}/${total} · Devultur media verification</title>
<style>
*{box-sizing:border-box}body{margin:8vh auto;padding:0 22px;max-width:740px;font:16px/1.5 system-ui;color:#172724;background:#fafbf9;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
header,li{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}header,footer{font-size:14px;color:#49635c}
h1{margin:24px 0 4px;font-size:clamp(24px,5vw,36px);line-height:1.18}progress{width:100%;height:20px;accent-color:#067358}
ul{padding:0;margin:20px 0}li{border-bottom:1px solid #d9e3de;padding:10px 0}section{color:#a3351c}section li{display:block}a{color:#056957}
</style><body><header><strong>Devultur / ${escapeHtml(label)}</strong><span>${Math.floor(elapsed / 60)}m ${elapsed % 60}s</span></header>
<h1>${escapeHtml(status ? status.toUpperCase() : current)}</h1>
<p>${total ? `${Math.floor((completed * 100) / total)}% · ${completed} / ${total} completed · ${Math.max(0, total - completed)} remaining` : status ? "No checks scheduled" : "Preparing checks"} · ${failed.length} issues</p>
<progress max="${total || 1}" value="${completed}"></progress><ul>${rows}</ul>
${stages.some((stage) => stage.name === "Mutations") ? `<p>Mutations · ${caught} caught · ${survived} survived</p>` : ""}
<section>${error ? escapeHtml(error) : ""}${issues ? `<h2>Issues</h2><ul>${issues}</ul>` : ""}</section>
<footer>${status && !error ? `<a href="${run}.json">Results JSON</a>` : status ? escapeHtml(current) : "Refreshes every 2s"} · ${run} · Updated ${new Date().toISOString()}</footer>
${
	status
		? ""
		: `<script type="module">
if (Date.now() - ${Date.now()} < 30000) setTimeout(() => location.reload(), 2000);
else document.querySelector("footer").textContent = "No recent updates. Reload to check whether the run resumed.";
</script>`
}</body></html>`;
		try {
			if (!announced) mkdirSync(runs, { recursive: true, mode: 0o700 });
			writeReport(file, html);
			if (!announced) console.error("Media progress", pathToFileURL(file).href);
			announced = true;
			warned = false;
		} catch (cause) {
			if (!warned || status) console.error("Progress unavailable", message(cause));
			warned = true;
		}
	}
	render();
	const timer = setInterval(render, 1000);
	timer.unref();
	function interrupt() {
		render("interrupted", "Stopped before the report was saved.");
		process.exit(130);
	}
	process.once("SIGINT", interrupt);
	process.once("SIGTERM", interrupt);
	return {
		run,
		plan(steps: Stage[]) {
			stages = steps.filter((step) => step.count > 0);
		},
		show(task: string, finished: readonly Result[] | (() => readonly Result[]) = []) {
			const isFirst = current === "Preparing checks";
			current = task;
			snapshot = typeof finished === "function" ? finished : () => finished;
			if (isFirst || task === "Reach oracle" || task.startsWith("Mutation · vitest")) render();
		},
		finish(status: Status, finished: readonly Result[] = snapshot(), error?: string) {
			clearInterval(timer);
			process.off("SIGINT", interrupt);
			process.off("SIGTERM", interrupt);
			snapshot = () => finished;
			render(status, error);
		},
	};
}
export type Progress = ReturnType<typeof dashboard>;
