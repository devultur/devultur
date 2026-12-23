// HLS segments go up while ffmpeg is still encoding, so the renditions never pile up on the runner's disk (with the
// source streamed, a long 4K fits a 20 GB disk). ffmpeg writes each segment as `<name>.ts.tmp` and renames it once
// complete (`-hls_flags temp_file`), so every `*.ts` on disk is final: it's uploaded, its size recorded for the
// master playlist's BANDWIDTH (segment-rates in transcode-ladder.ts) and deleted. The rest (last segments, playlists)
// goes up in the upload loop after the encode, as before.
import { putOutput } from "./upload-script";

/** `<segment> <bytes>` per segment already uploaded and deleted. */
export const SEGMENT_SIZES_FILE = "/tmp/segment-sizes";

/**
 * Shell that defines `upload_ready_segments`. A failed upload (after retries) sets `STAGE=uploading` and returns 1:
 * with `set -e` the script stops and `transcode.failed` says it failed uploading (retriable), not encoding.
 *
 * And `check_disk`, which stops the job once the disk filled up: ffmpeg's HLS output ignores a write that fails, so it
 * goes on, exits 0 and leaves its segments cut or empty. It runs right before each segment is deleted, because from then on
 * there's room again and nobody could tell. It tries to write instead of asking `df`, which leaves out the blocks that only
 * root can use.
 */
export function segmentUploadFunction(outputPrefix: string): string {
	return [
		"check_disk() {",
		"  if dd if=/dev/zero of=/tmp/disk-check bs=65536 count=4 2> /dev/null; then rm -f /tmp/disk-check; return 0; fi",
		"  rm -f /tmp/disk-check",
		'  STAGE="writing to a full disk"',
		"  return 1",
		"}",
		"upload_ready_segments() {",
		"  check_disk || return 1",
		"  for SEG in /tmp/output/*.ts; do",
		'    [ -e "$SEG" ] || continue',
		'    SEG_NAME=$(basename "$SEG")',
		"    SEG_BYTES=$(wc -c < \"$SEG\" | tr -d ' ')",
		`    if ! ${putOutput("$SEG", `${outputPrefix}$SEG_NAME`, "video/mp2t")}; then`,
		"      STAGE=uploading",
		"      return 1",
		"    fi",
		"    check_disk || return 1",
		`    echo "$SEG_NAME $SEG_BYTES" >> ${SEGMENT_SIZES_FILE}`,
		'    rm -f "$SEG"',
		"  done",
		"}",
	].join("\n");
}
