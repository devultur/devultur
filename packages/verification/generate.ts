import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const directory = join(import.meta.dirname, "app/public");
function generate(filter: string, ...args: string[]) {
	execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", filter, ...args], { cwd: directory });
}
for (const [name, size] of Object.entries({ wide: "320x180", classic: "240x180", portrait: "180x320" })) {
	generate(
		`testsrc2=size=${size}:rate=10:duration=12`,
		"-an",
		"-c:v",
		"libvpx",
		"-threads",
		"1",
		"-g",
		"10",
		"-b:v",
		"110k",
		"-fflags",
		"+bitexact",
		`${name}.webm`,
	);
}
generate("color=orange:size=160x90", "-frames:v", "1", "-threads", "1", "sprite.png");
function track(name: string, text: string) {
	writeFileSync(join(directory, `${name}.vtt`), `WEBVTT\n\n${text}\n`);
}
for (const [name, cue] of Object.entries({
	short: "Hola <b>mundo</b>",
	double: "Primera línea\nSegunda línea",
	long: "Primera línea\nSegunda línea\nTercera línea",
	storyboard: "sprite.png#xywh=0,0,160,90",
})) {
	track(name, `00:00:00.000 --> 00:00:10.000\n${cue}`);
}
const timestamp = (second: number) => `00:00:${String(second).padStart(2, "0")}.000`;
track(
	"transcript",
	Array.from({ length: 55 }, (_, index) => `${timestamp(index)} --> ${timestamp(index + 1)}\nLine ${index + 1}`).join(
		"\n\n",
	),
);
