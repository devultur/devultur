// HLS segments go up while ffmpeg is still encoding, so the renditions never pile up on the runner's disk (with the
// source streamed, a long 4K fits a 20 GB disk). ffmpeg writes each segment as `<name>.ts.tmp` and renames it once
// complete (`-hls_flags temp_file`), so every `*.ts` on disk is final: it's uploaded, its size recorded for the
// master playlist's BANDWIDTH (segment-rates in transcode-ladder.ts) and deleted. The rest (last segments, playlists)
// goes up in the upload loop after the encode, as before.
import { RESOURCE_SECURITY_HEADER } from "../helpers";

/** `<segment> <bytes>` per segment already uploaded and deleted. */
export const SEGMENT_SIZES_FILE = "/tmp/segment-sizes";

/**
 * Shell that defines `upload_ready_segments`. A failed upload (after retries) sets `STAGE=uploading` and returns 1:
 * with `set -e` the script stops and `transcode.failed` says it failed uploading (retriable), not encoding.
 */
export function segmentUploadFunction(outputPrefix: string): string {
	return [
		"upload_ready_segments() {",
		"  for SEG in /tmp/output/*.ts; do",
		'    [ -e "$SEG" ] || continue',
		'    SEG_NAME=$(basename "$SEG")',
		"    SEG_BYTES=$(wc -c < \"$SEG\" | tr -d ' ')",
		`    if ! curl -sS --fail --retry 3 --retry-delay 2 --retry-connrefused -o /dev/null -X PUT "$WORKER_URL/v1/upload/${outputPrefix}$SEG_NAME" -H "Authorization: Bearer $UPLOAD_CREDENTIAL" -H "${RESOURCE_SECURITY_HEADER}: $RESOURCE_SECURITY" -H "Content-Type: video/mp2t" --data-binary "@$SEG"; then`,
		"      STAGE=uploading",
		"      return 1",
		"    fi",
		`    echo "$SEG_NAME $SEG_BYTES" >> ${SEGMENT_SIZES_FILE}`,
		'    rm -f "$SEG"',
		"  done",
		"}",
	].join("\n");
}
