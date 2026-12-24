// What the encode ended in. ffmpeg's exit code isn't enough: it fails the same way when the file is wrong and when a
// streamed one stops being served, and it exits with 0 when it lost the source halfway or had nothing to encode.
import { MEASURE_LOG, TOLERANCE_SECONDS } from "./duration-script";

const ENCODE_LOG = "/tmp/ffmpeg.log";

/** What a video that lost nothing can lack at its end. Less than a fragment, which browsers make as short as a second. */
const MISSING_SECONDS = 0.5;

/** Environment that makes ffmpeg leave its warnings in a file, besides printing what it always does. */
export const warningsTo = (file: string) => `FFREPORT="file=${file}:level=24"`;

/** Goes before the `ffmpeg` of the encode. */
export const ENCODE_ENV = warningsTo(ENCODE_LOG);

/** Whether a request for the source failed or was cut, by ffmpeg's warnings. It warns also of those it recovers from. */
export const sourceTroubleTest = (log: string) => `grep -qsE "Will reconnect|HTTP error" ${log}`;

/**
 * Whether ffmpeg lost its source and says that it gave up: a read that ends in an error is one it didn't recover from. Until
 * ffmpeg 6.0 that message was only the URL and the error.
 */
export const lostSourceTest = (log: string) =>
	`${sourceTroubleTest(log)} && grep -qsE "Error during demuxing|Error opening input|^https?://[^ ]+: " ${log}`;

/**
 * Shell that defines `encode_failed <exit code>`, which ends the job. `STAGE=encoding` blames the file (not retriable), so
 * it changes it when the machine or the worker are to blame: ffmpeg got killed (255 is how it exits when it's told to
 * stop), ran out of disk (228 is its ENOSPC, but older versions exit with 1) or lost its source. It needs `check_disk`
 * (segment-upload-script.ts).
 */
export function encodeFailedFunction(): string {
	return [
		"encode_failed() {",
		'  case "$1" in',
		'    137) STAGE="encoding, out of memory" ;;',
		'    143|255) STAGE="encoding, stopped by the host" ;;',
		'    228) STAGE="writing to a full disk" ;;',
		`    *) if ! check_disk; then :; elif ${sourceTroubleTest(ENCODE_LOG)}; then STAGE=downloading; elif [ -n "$INPUT_URL" ] && ! can_fetch_source; then STAGE=downloading; fi ;;`,
		"  esac",
		'  exit "$1"',
		"}",
	].join("\n");
}

/**
 * Shell that stops the job if a request for the source failed during the encode and the video ends before the source does.
 * ffmpeg doesn't always say that it gave up: a fragmented MP4 ends at the fragment it couldn't ask for while it was opened,
 * and since ffmpeg 7.1 a refused request can look like the end of the file. So the source is read again to see where it ends.
 * If that read had trouble too, it's at least as long as it said before.
 */
function wholeSourceScript(): string[] {
	return [
		`if ${sourceTroubleTest(ENCODE_LOG)}; then`,
		"  SOURCE_END=$DURATION",
		"  measure_source",
		`  if ! ${sourceTroubleTest(MEASURE_LOG)}; then SOURCE_END=0; fi`,
		`  if awk -v before="$SOURCE_END" -v measured="\${MEASURED% *}" -v encoded="$ENCODED" 'BEGIN { end = before + 0 > measured + 0 ? before : measured; exit !(encoded < end - ${MISSING_SECONDS}) }'; then echo "[transcode] the source was lost: encoded $ENCODED of $DURATION seconds"; STAGE=downloading; exit 1; fi`,
		"fi",
	];
}

/**
 * Shell for an encode that exited with 0: stops the job if it isn't whole, and leaves in `DURATION` what came out, if it
 * isn't what the source said. The outputs say it, not ffmpeg's `out_time_us`: depending on the version, it's the output that
 * ended first or it counts the whole sheet of the storyboard.
 */
export function encodedDurationScript(): string[] {
	return [
		"encoded_seconds() {",
		"  {",
		`    awk -F'[:,]' 'FNR == 1 { total = 0 } $1 == "#EXTINF" { total += $2; printf "%.3f\\n", total }' /tmp/output/*.m3u8 2> /dev/null || true`,
		'    for OUT in /tmp/mp4/*.mp4; do if [ -e "$OUT" ]; then ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT"; fi; done',
		`  } | awk '$1 + 0 > longest { longest = $1 + 0 } END { printf "%.3f", longest }'`,
		"}",
		"ENCODED=$(encoded_seconds)",
		`if ${lostSourceTest(ENCODE_LOG)}; then echo "[transcode] the source was lost: encoded $ENCODED of $DURATION seconds"; STAGE=downloading; exit 1; fi`,
		`if [ "$ENCODED" = 0.000 ]; then echo "[transcode] ffmpeg encoded nothing"; STAGE=encoding; if ${sourceTroubleTest(ENCODE_LOG)}; then STAGE=downloading; fi; exit 1; fi`,
		...wholeSourceScript(),
		// A playlist only counts its video. Its audio may go on, and a streamed source wasn't measured.
		`if [ -z "$AUDIO_END" ] && awk -v duration="$DURATION" -v encoded="$ENCODED" 'BEGIN { exit !(encoded < duration - ${TOLERANCE_SECONDS}) }'; then measure_source; fi`,
		`DURATION=$(awk -v duration="$DURATION" -v encoded="$ENCODED" -v audio="$AUDIO_END" 'BEGIN { actual = encoded + 0 > audio + 0 ? encoded : audio; off = duration - actual; if (off < 0) off = -off; if (off > ${TOLERANCE_SECONDS}) duration = actual; print duration }')`,
	];
}
