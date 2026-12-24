// How far the encode is, for `transcode.progress`. ffmpeg's `-progress` isn't enough: it says nothing until every output has
// a frame, and the first one of the storyboard comes out when its sheet is full, which in most videos is at the end.

/** Where ffmpeg writes the time of each frame that it encodes, one a line. */
const ENCODED_AT = "/tmp/encoded-at";

/**
 * Shell that leaves in `$ENCODED_AT_ARGS` the options that make ffmpeg write it for the first output, which is always a video.
 * They go before the outputs. ffmpeg has them since 6.0: before, there's only what `-progress` says.
 */
export function encodeProgressSetup(): string[] {
	return [
		`rm -f ${ENCODED_AT}`,
		'ENCODED_AT_ARGS=""',
		`if ffmpeg -hide_banner -h long 2> /dev/null | grep -q -- "-stats_enc_post_fmt"; then ENCODED_AT_ARGS="-stats_enc_post:v:0 ${ENCODED_AT} -stats_enc_post_fmt:v:0 {t}"; fi`,
	];
}

/** Shell that reports the percentage that is encoded, when it's more than the last one. Requires `$DURATION`. */
export function encodeProgressFunction(videoId: string): string {
	return [
		"LAST_PCT=0",
		"report_encode_progress() {",
		`  ENCODED_NOW=$(tail -n 1 ${ENCODED_AT} 2> /dev/null || true)`,
		`  if [ -z "$ENCODED_NOW" ]; then ENCODED_NOW=$(awk -F= '$1 == "out_time_us" && $2 + 0 > 0 { at = $2 / 1000000 } END { print at }' /tmp/ffmpeg_progress 2> /dev/null || true); fi`,
		`  PCT=$(awk -v at="$ENCODED_NOW" -v d="$DURATION" 'BEGIN { p = d > 0 ? int(at * 100 / d) : 0; if (p > 100) p = 0; print p }')`,
		'  if [ "$PCT" -le "$LAST_PCT" ]; then return 0; fi',
		"  LAST_PCT=$PCT",
		`  send_event "{\\"event\\":\\"transcode.progress\\",\\"videoId\\":\\"${videoId}\\",\\"currentSegment\\":$PCT,\\"totalSegments\\":100,\\"phase\\":\\"encoding\\"}"`,
		"}",
	].join("\n");
}
