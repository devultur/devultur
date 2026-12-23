// What the encode ended in. ffmpeg's exit code isn't enough: it fails the same way when the file is wrong and when a
// streamed one stops being served, and it exits with 0 when the source ran out before its end or had nothing to encode.
import { TOLERANCE_SECONDS } from "./duration-script";
import { INPUT_ARGS } from "./input-script";

const ENCODE_LOG = "/tmp/ffmpeg.log";
const MEASURE_LOG = "/tmp/ffprobe.log";

/** Environment that makes ffmpeg and ffprobe leave their warnings in a file, besides printing what they always do. */
const logsTo = (file: string) => `FFREPORT="file=${file}:level=24"`;
/** They warn each time they lose the source, also if it comes back. */
const lostSource = (file: string) => `grep -qs "Will reconnect" ${file}`;

/** Goes before the `ffmpeg` of the encode. */
export const ENCODE_ENV = logsTo(ENCODE_LOG);

/**
 * Shell that defines `encode_failed <exit code>`, which ends the job. `STAGE=encoding` blames the file (not retriable), so
 * it changes it when the machine or the worker are to blame: ffmpeg got killed or ran out of disk (228 is its ENOSPC), or
 * a streamed source decodes now, or can't be read.
 */
export function encodeFailedFunction(): string {
	return [
		"encode_failed() {",
		'  case "$1" in',
		'    137) STAGE="encoding, out of memory" ;;',
		'    143) STAGE="encoding, stopped by the host" ;;',
		'    228) STAGE="writing to a full disk" ;;',
		'    *) if [ -n "$INPUT_URL" ]; then',
		`      if ! can_fetch_source || ffmpeg -nostdin -v error ${INPUT_ARGS} -map 0:v:0 -t 1 -f null -; then STAGE=downloading; fi`,
		"    fi ;;",
		"  esac",
		'  exit "$1"',
		"}",
	].join("\n");
}

/**
 * Shell for an encode that exited with 0: stops the job if it isn't whole, and leaves in `DURATION` what ffmpeg encoded, if
 * it isn't what the source said.
 */
export function encodedDurationScript(): string[] {
	return [
		`ENCODED=$(awk -F= '$1 == "out_time_us" && $2 + 0 > 0 { us = $2 } END { printf "%.3f", us / 1000000 }' /tmp/ffmpeg_progress)`,
		'if [ "$ENCODED" = 0.000 ]; then echo "[transcode] ffmpeg encoded nothing"; exit 1; fi',
		`is_whole() { awk -v encoded="$ENCODED" -v source="$1" 'BEGIN { exit !(source + 0 > 0 && encoded >= source - ${TOLERANCE_SECONDS}) }'; }`,
		// ffmpeg gives up on a connection that doesn't come back, and takes it for the end of the file. Then the packets say if
		// it was the end, unless reading them has the same problem.
		`if ${lostSource(ENCODE_LOG)} && ! is_whole "$DURATION"; then`,
		'  echo "[transcode] the source was interrupted: encoded $ENCODED of $DURATION seconds"',
		`  MEASURED=$(export ${logsTo(MEASURE_LOG)}; measure_source 0)`,
		`  if ${lostSource(MEASURE_LOG)} || ! is_whole "$MEASURED"; then STAGE=downloading; exit 1; fi`,
		"fi",
		`DURATION=$(awk -v duration="$DURATION" -v encoded="$ENCODED" 'BEGIN { off = duration - encoded; if (off < 0) off = -off; if (off > ${TOLERANCE_SECONDS}) duration = encoded; print duration }')`,
	];
}
