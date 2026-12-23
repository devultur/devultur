// How long the source is. Its header usually says it, but some files don't (what a browser records) and some say it wrong
// (an edited header, several recordings joined into one file), and the app charges and allows by that number. So the
// packets of the file have the last word, and once it's encoded, what ffmpeg encoded.
import { INPUT_ARGS } from "./input-script";
import type { TranscodePlan } from "./plan";

/** How far off the header can be and still be right: it's rounded, and the audio rarely ends with the video. */
export const TOLERANCE_SECONDS = 1;

// Adds up the time from each packet to the next, in the first video stream and in the first audio one, and prints the
// longest of the two. A packet marked as discarded is outside of the file's edit list, so ffmpeg doesn't encode it. A clock
// that goes back is another recording joined to the file, which ffmpeg puts after the previous one.
// With `tail=0` it's the time of the last packet, which is what ffmpeg calls the time it has encoded.
const LENGTH_AWK = [
	'($1 != "video" && $1 != "audio") || $6 ~ /D/ { next }',
	"{",
	'  at = $4 == "N/A" ? $3 : $4; if (at == "N/A") next',
	"  stream = $1 SUBSEP $2",
	"  if (stream in last) { step = at - last[stream]; total[stream] += step < 0 ? packet[stream] : step }",
	"  last[stream] = at; if ($5 + 0 > 0) packet[stream] = $5",
	"}",
	"END {",
	"  for (stream in last) {",
	"    split(stream, part, SUBSEP)",
	"    if (!(part[1] in first) || part[2] + 0 < first[part[1]]) first[part[1]] = part[2] + 0",
	"  }",
	"  for (type in first) {",
	"    stream = type SUBSEP first[type]; seconds = total[stream] + tail * packet[stream]",
	"    if (seconds > longest) longest = seconds",
	"  }",
	'  printf "%.3f", longest',
	"}",
].join("\n");

/** Shell that defines `measure_source <tail>`: it reads the whole file, without decoding it. */
export function measureFunction(plan: Pick<TranscodePlan, "stripAudio">): string {
	const streams = plan.stripAudio ? "-select_streams v:0 " : "";
	const entries = "packet=codec_type,stream_index,pts_time,dts_time,duration_time,flags";
	return [
		"measure_source() {",
		`  ffprobe -v error ${streams}-show_entries ${entries} -of csv=p=0 ${INPUT_ARGS} | awk -F, -v tail="$1" '${LENGTH_AWK}'`,
		"}",
	].join("\n");
}

/** Shell that leaves `DURATION`, in seconds. Stops the job if nothing says how long the source is. */
export function durationScript(plan: Pick<TranscodePlan, "stripAudio">): string[] {
	return [
		measureFunction(plan),
		`HEADER=$(ffprobe -v error -show_entries format=duration -of csv=p=0 ${INPUT_ARGS} | awk '$1 + 0 > 0 { print $1; exit }')`,
		// A streamed source isn't on the disk: measuring it would download it one more time, so only if there's no other way.
		'if [ -z "$INPUT_URL" ] || [ -z "$HEADER" ]; then MEASURED=$(measure_source 1); else MEASURED=0; fi',
		`DURATION=$(awk -v header="$HEADER" -v measured="$MEASURED" 'BEGIN { off = header - measured; if (off < 0) off = -off; if (header != "" && (measured + 0 == 0 || off <= ${TOLERANCE_SECONDS})) print header; else if (measured + 0 > 0) print measured }')`,
		'if [ -z "$DURATION" ]; then echo "[transcode] nothing says how long the source is"; exit 1; fi',
	];
}
