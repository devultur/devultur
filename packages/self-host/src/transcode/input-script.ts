// Where the encode reads the source from. A source that fits comfortably on the runner's disk is downloaded to
// /tmp/input, as before: local reads are the fastest and survive a network blip. One that doesn't (a long 4K raw on a
// runner with a small disk) is read by ffmpeg straight from the Worker over HTTP, with Range requests and reconnects,
// so it never takes disk space. Every ffmpeg/ffprobe call that reads the source uses `INPUT_ARGS`.

import { RETRIED_CURL } from "./upload-script";

/** Download only when the disk has at least this many times the source free (room left for MP4s and segments). */
export const DOWNLOAD_HEADROOM = 2;

/**
 * ffmpeg/ffprobe input arguments for the source: `-i /tmp/input`, or the Worker URL with the download token as a
 * header (never in the URL, which ffmpeg prints on errors) and reconnects, also after an error of the Worker itself or a
 * minute of silence, which ffmpeg would wait out forever. The `\${…}` are escaped: they are shell, expanded at run time
 * (the quoted header stays one argument in sh, dash and busybox).
 */
export const INPUT_ARGS = `\${INPUT_URL:+-reconnect 1 -reconnect_on_network_error 1 -reconnect_on_http_error 429,5xx -reconnect_delay_max 30 -rw_timeout 60000000 -headers "Authorization: Bearer $DOWNLOAD_TOKEN"} -i "\${INPUT_URL:-/tmp/input}"`;

/**
 * Shell that sets `INPUT_URL` (stream) or downloads to /tmp/input (and leaves `INPUT_URL` empty). Also defines
 * `can_fetch_source`, which asks the worker for one byte of it.
 */
export function inputScript(): string[] {
	return [
		`can_fetch_source() { ${RETRIED_CURL} -r 0-0 "$SOURCE_URL" -H "Authorization: Bearer $DOWNLOAD_TOKEN" > /dev/null; }`,
		'SOURCE_URL="$WORKER_URL/v1/media/$INPUT_KEY"',
		// The size from a HEAD; unknown (no Content-Length, HEAD refused) → 0, which downloads as before.
		`INPUT_BYTES=$(${RETRIED_CURL} -I --max-time 60 "$SOURCE_URL" -H "Authorization: Bearer $DOWNLOAD_TOKEN" 2>/dev/null | tr -d '\\r' | sed -n 's/^[Cc]ontent-[Ll]ength: *//p' | tail -1 || true)`,
		'case "$INPUT_BYTES" in ""|*[!0-9]*) INPUT_BYTES=0 ;; esac',
		"FREE_BYTES=$(( $(df -Pk /tmp | awk 'NR==2 {print $4}') * 1024 ))",
		// `TRANSCODE_STREAM_ABOVE_BYTES` on the Worker: also stream any source larger than that (0 or unset = only when
		// the disk is short).
		'STREAM_ABOVE="$STREAM_ABOVE_BYTES"',
		'case "$STREAM_ABOVE" in ""|*[!0-9]*) STREAM_ABOVE=0 ;; esac',
		"IS_STREAMED=false",
		`if [ "$INPUT_BYTES" -gt 0 ] && [ $((INPUT_BYTES * ${DOWNLOAD_HEADROOM})) -gt "$FREE_BYTES" ]; then IS_STREAMED=true; fi`,
		'if [ "$STREAM_ABOVE" -gt 0 ] && [ "$INPUT_BYTES" -gt "$STREAM_ABOVE" ]; then IS_STREAMED=true; fi',
		'INPUT_URL=""',
		'if [ "$IS_STREAMED" = true ]; then',
		'  INPUT_URL="$SOURCE_URL"',
		// When the worker doesn't serve the source, ffmpeg only says it can't read it, which would be reported as a problem
		// of the file.
		"  can_fetch_source",
		'  echo "[transcode] streaming input from the worker ($INPUT_BYTES bytes, $FREE_BYTES free on disk)"',
		"else",
		// The input (raw, private) is downloaded with the service download token, not the upload credential: the
		// delivery gate requires a valid viewer token for private media. The worker decrypts the raw if it's encrypted.
		// `-C -`: after a cut, the next try only asks for the rest.
		"  rm -f /tmp/input",
		`  ${RETRIED_CURL} -C - -o /tmp/input "$SOURCE_URL" -H "Authorization: Bearer $DOWNLOAD_TOKEN"`,
		'  echo "[transcode] input downloaded: $(du -h /tmp/input | cut -f1)"',
		"fi",
	];
}
