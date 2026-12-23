// How long the source is. Its header usually says it, but some files don't (what a browser records) and some say it wrong
// (an edited header, several recordings joined into one file), and the app charges and allows by that number. So the
// packets of the file have the last word, and once it's encoded, what came out.
import { lostSourceTest, warningsTo } from "./encode-outcome-script";
import { INPUT_ARGS } from "./input-script";
import type { TranscodePlan } from "./plan";

/** How far off the header can be and still be right: it's rounded, and the audio rarely ends with the video. */
export const TOLERANCE_SECONDS = 1;

export const MEASURE_LOG = "/tmp/measure.log";

// `framecrc` prints a packet per line, `stream, dts, pts, duration, size, crc` and its flags if it isn't a plain keyframe,
// after a line with the time base of each stream. Flag 4 is a packet that the file's edit list leaves out.
const LENGTHS_AWK = [
	'/^#tb/ { split($3, unit, "/"); seconds[$2 + 0] = unit[1] / unit[2]; next }',
	"/^#/ || $3 + 0 < -9e18 || /F=0x[0-9A-F]*[4-7C-F](,|$)/ { next }",
	"{ end = ($3 + $4) * seconds[$1 + 0]; if (end > last[$1 + 0]) last[$1 + 0] = end }",
	'END { printf "%.3f %.3f", last[0], last[1] }',
].join("\n");

/**
 * Shell that defines `measure_source`, which leaves in `MEASURED` when the video and the audio end, and in `AUDIO_END` the
 * second one. ffmpeg copies the whole file without decoding it, so its clock starts where the encode's does, and jumps and
 * goes back like it.
 */
export function measureFunction(plan: Pick<TranscodePlan, "stripAudio">): string {
	const maps = plan.stripAudio ? "-map 0:V:0" : '-map 0:V:0 -map "0:a:0?"';
	return [
		"measure_source() {",
		`  MEASURED=$(${warningsTo(MEASURE_LOG)} ffmpeg -nostdin -v error ${INPUT_ARGS} ${maps} -c copy -copyinkf -f framecrc - | awk '${LENGTHS_AWK}')`,
		'  AUDIO_END=$(echo "$MEASURED" | cut -d " " -f2)',
		"}",
	].join("\n");
}

/**
 * Shell that leaves `DURATION`, in seconds, and `AUDIO_END` empty if nobody knows it. Stops the job if nothing says how long
 * the source is.
 */
export function durationScript(plan: Pick<TranscodePlan, "stripAudio">): string[] {
	return [
		measureFunction(plan),
		`HEADER=$(ffprobe -v error -show_entries format=duration -of csv=p=0 ${INPUT_ARGS} | awk '$1 + 0 > 0 { print $1; exit }')`,
		`MEASURED=0; AUDIO_END=${plan.stripAudio ? "0" : ""}`,
		// A streamed source isn't on the disk: measuring it would download it one more time, so only if there's no other way.
		'if [ -z "$INPUT_URL" ] || [ -z "$HEADER" ]; then',
		"  measure_source",
		`  if ${lostSourceTest(MEASURE_LOG)}; then echo "[transcode] the source was lost while measuring it"; STAGE=downloading; exit 1; fi`,
		"fi",
		`DURATION=$(awk -v header="$HEADER" -v ends="$MEASURED" 'BEGIN { split(ends, end, " "); measured = end[1] + 0 > end[2] + 0 ? end[1] : end[2]; off = header - measured; if (off < 0) off = -off; if (header != "" && (measured + 0 == 0 || off <= ${TOLERANCE_SECONDS})) print header; else if (measured + 0 > 0) print measured }')`,
		'if [ -z "$DURATION" ]; then echo "[transcode] nothing says how long the source is"; exit 1; fi',
	];
}
