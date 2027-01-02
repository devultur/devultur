// Uploading an output from the runner to the worker: single PUT up to the threshold; above it, the upload routes'
// multipart (parts of `partSize`, the one the create call sets) to avoid hitting the body limit or the Worker's
// memory (a single PUT buffers the whole thing). The worker does the L4 encryption of a private asset either way.
import { RESOURCE_SECURITY_HEADER } from "../helpers";

/** Above this an output uploads via multipart (a 5 Mbps hero MP4 passes 50 MB in ~80 s). */
export const DERIVED_MULTIPART_THRESHOLD_BYTES = 50 * 1024 * 1024;

// Without `--fail` curl exits 0 when the worker refuses: the job would go on, report itself complete with an output
// missing, and the worker deletes the original of a complete job. And a request nobody answers fails after a while of
// silence, instead of holding the job.
export const curlWaiting = (silentSeconds: number | string) =>
	`curl -sS --fail --speed-limit 1 --speed-time ${silentSeconds}`;

/** Every request a job can't do without. */
export const RETRIED_CURL = `retry 3 2 ${curlWaiting(60)}`;

/**
 * Shell that defines `retry <times> <seconds between them> <command…>`. curl's own `--retry` waits for as long as a
 * `Retry-After` says, even hours, and its `--retry-max-time` exits with 0 after a refused request (curl 8.14.1).
 */
export function retryFunction(): string {
	return [
		"retry() {",
		"  RETRIES_LEFT=$1; RETRY_DELAY=$2; shift 2",
		'  until "$@"; do',
		"    RETRY_EXIT=$?",
		'    if [ "$RETRIES_LEFT" -le 0 ]; then return "$RETRY_EXIT"; fi',
		"    RETRIES_LEFT=$((RETRIES_LEFT - 1))",
		'    sleep "$RETRY_DELAY"',
		"  done",
		"}",
	].join("\n");
}

const AUTH = '-H "Authorization: Bearer $UPLOAD_CREDENTIAL"';
const SECURITY = `-H "${RESOURCE_SECURITY_HEADER}: $RESOURCE_SECURITY"`;

/** Shell that uploads the file at `file` to `key`, both shell words. Fails (exit ≠ 0) if the worker refuses it. */
export function putOutput(file: string, key: string, contentType: string): string {
	return `${RETRIED_CURL} ${AUTH} ${SECURITY} -H "Content-Type: ${contentType}" -X PUT "$WORKER_URL/v1/upload/${key}" --data-binary "@${file}" > /dev/null`;
}

// Field from a flat JSON response from the worker (no jq in the image: busybox sed). `etag` is captured up to the
// closing `"}` to keep escaped quotes as-is and pass them back to complete.
const jsonString = (field: string) => `sed -n 's/.*"${field}":"\\([^"]*\\)".*/\\1/p'`;
const jsonNumber = (field: string) => `sed -n 's/.*"${field}":\\([0-9]*\\).*/\\1/p'`;

/** Complete bodies of the uploads that wait for theirs. */
export const WAITING_UPLOADS = "/tmp/uploads";

/**
 * Shell that uploads a file in two steps, so that a job shows all its large files together, at its end:
 *
 * - `send_asset <file> <key> <content-type>` uploads the parts of a large one. Nobody sees it yet, and a job that fails leaves
 *   the earlier file as it was. A small one waits.
 * - `publish_asset <file> <key> <content-type>` completes that upload, or uploads the small one.
 *
 * They fail (exit ≠ 0) if the worker refuses the file or any step → with `set -e` the script aborts and the trap emits
 * `transcode.failed`.
 */
export function uploadAssetFunctions(thresholdBytes = DERIVED_MULTIPART_THRESHOLD_BYTES): string {
	return [
		// Each part is exactly `partSize` (the last one, the remainder): the worker rejects any other size.
		"upload_part() {",
		`  dd if="$ASSET_FILE" bs="$PART_SIZE" skip=$((PART - 1)) count=1 2>/dev/null | ${curlWaiting(60)} -X PUT "$WORKER_URL/v1/upload/$ASSET_KEY?uploadId=$UPLOAD_ID_QUERY&partNumber=$PART" ${AUTH} -H "Content-Type: application/octet-stream" --data-binary @-`,
		"}",
		"send_asset() {",
		'  ASSET_FILE="$1"; ASSET_KEY="$2"; ASSET_TYPE="$3"',
		"  ASSET_SIZE=$(wc -c < \"$ASSET_FILE\" | tr -d ' ')",
		`  if [ "$ASSET_SIZE" -le ${thresholdBytes} ]; then return; fi`,
		'  echo "[transcode] multipart upload of $ASSET_KEY ($ASSET_SIZE bytes)"',
		`  CREATED=$(${RETRIED_CURL} -X POST "$WORKER_URL/v1/upload/$ASSET_KEY?multipart=create" ${AUTH} ${SECURITY} -H "Content-Type: application/json" -d "{\\"size\\":$ASSET_SIZE,\\"contentType\\":\\"$ASSET_TYPE\\"}")`,
		`  UPLOAD_ID=$(printf '%s' "$CREATED" | ${jsonString("uploadId")})`,
		`  PART_SIZE=$(printf '%s' "$CREATED" | ${jsonNumber("partSize")})`,
		`  PART_COUNT=$(printf '%s' "$CREATED" | ${jsonNumber("partCount")})`,
		'  if [ -z "$UPLOAD_ID" ] || [ -z "$PART_SIZE" ] || [ -z "$PART_COUNT" ]; then return 1; fi',
		// R2's uploadId can contain `+`, `/` or `=`: it's URL-encoded in the query.
		"  UPLOAD_ID_QUERY=$(printf '%s' \"$UPLOAD_ID\" | sed -e 's/%/%25/g' -e 's/+/%2B/g' -e 's/\\//%2F/g' -e 's/=/%3D/g')",
		'  PARTS=""',
		"  PART=1",
		'  while [ "$PART" -le "$PART_COUNT" ]; do',
		"    PART_RESPONSE=$(retry 3 2 upload_part)",
		`    ETAG=$(printf '%s' "$PART_RESPONSE" | sed -n 's/.*"etag":"\\(.*\\)"}.*/\\1/p')`,
		'    if [ -z "$ETAG" ]; then return 1; fi',
		'    PARTS="$PARTS,{\\"partNumber\\":$PART,\\"etag\\":\\"$ETAG\\"}"',
		"    PART=$((PART + 1))",
		"  done",
		"  PARTS=$(printf '%s' \"$PARTS\" | cut -c2-)",
		`  mkdir -p ${WAITING_UPLOADS}`,
		`  printf '{"uploadId":"%s","parts":[%s]}' "$UPLOAD_ID" "$PARTS" > "${WAITING_UPLOADS}/$(basename "$ASSET_FILE")"`,
		"}",
		"publish_asset() {",
		`  WAITING="${WAITING_UPLOADS}/$(basename "$1")"`,
		'  if [ ! -e "$WAITING" ]; then',
		`    ${putOutput("$1", "$2", "$3")}`,
		"    return",
		"  fi",
		`  ${RETRIED_CURL} -X POST "$WORKER_URL/v1/upload/$2?multipart=complete" ${AUTH} -H "Content-Type: application/json" --data-binary "@$WAITING" > /dev/null`,
		"}",
	].join("\n");
}
