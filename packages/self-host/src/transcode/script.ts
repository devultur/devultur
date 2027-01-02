// `sh` script that runs inside the runner (Fly machine, container, VPS). Provider-agnostic: everything it
// needs comes in through env (INPUT_KEY, WORKER_URL, DOWNLOAD_TOKEN, CALLBACK_*, JOB_TICKET, KEY_B64, TRANSCODE_*) and
// state goes out through signed webhooks to `/v1/webhooks/transcode`.
import { masterPlaylistScript, SEGMENT_SECONDS } from "../transcode-ladder";
import type { MaxResolution } from "../types";
import { durationScript } from "./duration-script";
import { ENCODE_ENV, encodedDurationScript, encodeFailedFunction } from "./encode-outcome-script";
import { encodeProgressFunction, encodeProgressSetup } from "./encode-progress-script";
import { eventFunctions, SEND_TERMINAL } from "./event-script";
import { INPUT_ARGS, inputScript } from "./input-script";
import { encodeParamsJson, perTitleScript } from "./per-title";
import { legacyPlan, type TranscodePlan } from "./plan";
import { planSetupScript, sourceSizeScript } from "./plan-script";
import { hasAudioScript, posterScript } from "./poster-script";
import { segmentUploadFunction } from "./segment-upload-script";
import { STORYBOARD, storyboardUploadScript, storyboardVttScript } from "./storyboard-script";
import { putOutput, retryFunction, uploadAssetFunctions, WAITING_UPLOADS } from "./upload-script";
import { isTranscodeId } from "./video-id";

// Encode measurement for the Worker's operator (it's logged and a plugin reads it; the app's webhook doesn't get
// it): ffmpeg wall clock, vCPU and runner, highest rendition (`duration`, already in the event, = source duration) and
// per-title encode: complexity score (`null` without a probe), probe seconds and CRF/maxrate per rung.
function encodeJson(plan: TranscodePlan): string {
	const fields = [
		'\\"seconds\\":$ENCODE_SECONDS',
		'\\"cpus\\":$TRANSCODE_CPUS',
		'\\"topRung\\":\\"$TOP_RES\\"',
		'\\"runner\\":\\"$TRANSCODE_RUNNER\\"',
		'\\"complexity\\":$PT_SCORE',
		'\\"probeSeconds\\":$PROBE_SECONDS',
		`\\"params\\":${encodeParamsJson(plan)}`,
	];
	return `\\"encode\\":{${fields.join(",")}}`;
}

// After the encode, each output from /tmp/outputs.list with its real size (`width`/`height` of the frame or the
// MP4), into OUTPUTS_JSON: comma-separated `{variant,kind,rung,key,width,height}`, ready for `"renditions":[…]`.
export function renditionsScript(): string[] {
	return [
		'OUTPUTS_JSON=""',
		"while read -r O_PROBE O_JSON; do",
		'  O_DIMS=$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0 "$O_PROBE" | head -1)',
		'  O_W=$(echo "$O_DIMS" | cut -s -d, -f1)',
		'  O_H=$(echo "$O_DIMS" | cut -s -d, -f2)',
		'  case "$O_W" in ""|*[!0-9]*) O_W=0 ;; esac',
		'  case "$O_H" in ""|*[!0-9]*) O_H=0 ;; esac',
		'  OUTPUTS_JSON="$OUTPUTS_JSON,$O_JSON,\\"width\\":$O_W,\\"height\\":$O_H}"',
		"done < /tmp/outputs.list",
		"OUTPUTS_JSON=$(printf '%s' \"$OUTPUTS_JSON\" | cut -c2-)",
	];
}

// Preset outputs for the client (only if the plan reports them): keys, poster and whether audio was kept. The
// worker (webhooks.ts) turns them into stable URLs before forwarding them.
function outputsReportJson(plan: TranscodePlan, posterKey: string): string {
	if (!plan.reportsOutputs) return "";
	const formats = plan.posterFormats.map((format) => `\\"${format}\\"`).join(",");
	return [
		"",
		'\\"renditions\\":[$OUTPUTS_JSON]',
		`\\"posterKey\\":\\"${posterKey}\\"`,
		`\\"posterFormats\\":[${formats}]`,
		'\\"hasAudio\\":$HAS_AUDIO',
	].join(",");
}

export interface BuildScriptOptions {
	videoId: string;
	maxResolution: MaxResolution;
	outputPrefix: string;
	thumbnailKey: string;
	/** Output plan; absent → the legacy HLS ladder up to `maxResolution`. */
	plan?: TranscodePlan;
	/** Poster key; absent → `poster.jpg` next to the thumbnail. */
	posterKey?: string;
	/** MP4 prefix; absent → `mp4/` next to `hls/`. */
	mp4Prefix?: string;
	/** Storyboard prefix; absent → `storyboard/` next to `hls/`. */
	storyboardPrefix?: string;
	/** Multipart threshold for large outputs (tests). Absent → `DERIVED_MULTIPART_THRESHOLD_BYTES`. */
	multipartThresholdBytes?: number;
	encrypt?: boolean;
}

export function buildScript(options: BuildScriptOptions): string {
	if (!isTranscodeId(options.videoId)) throw new Error("A transcode can't run for this video id");
	// L4: HLS muxer option to encrypt the segments (AES-128 CBC) reading the keyinfo. Empty if the
	// video isn't encrypted → ladder identical to today. Private MP4s are encrypted at rest in the PUT (file-level L4).
	const hlsKeyOption = options.encrypt ? "-hls_key_info_file /tmp/enc.keyinfo " : "";
	const plan = options.plan ?? legacyPlan(options.maxResolution);
	const playlistKey = `${options.outputPrefix}playlist.m3u8`;
	const mp4Prefix = options.mp4Prefix ?? options.outputPrefix.replace(/hls\/$/, "mp4/");
	const posterKey = options.posterKey ?? options.thumbnailKey.replace(/[^/]+$/, "poster.jpg");
	const storyboardPrefix = options.storyboardPrefix ?? options.outputPrefix.replace(/hls\/$/, "storyboard/");
	const ladderSetup = planSetupScript(plan, hlsKeyOption, { playlistKey, mp4Prefix });

	return [
		"set -e",
		// awk's numbers go into JSON: a locale with decimal commas would break it.
		"export LC_ALL=C",
		retryFunction(),
		eventFunctions(),
		uploadAssetFunctions(options.multipartThresholdBytes),
		segmentUploadFunction(options.outputPrefix),
		encodeFailedFunction(),
		encodeProgressFunction(options.videoId),
		// With `set -e`, any failing command aborts the script and the machine self-destructs
		// WITHOUT sending `transcode.complete` → the client would be stuck in "transcoding". This trap
		// emits `transcode.failed` on abnormal exit so the webhook still arrives. `STAGE`
		// gives context on where it failed; `COMPLETED` keeps it from firing after a successful finish.
		"STAGE=starting",
		// The name of this job in its HLS files. Not in the script, which is the same for the same conversion.
		'case "$RUN_NAME" in ""|*[!a-z0-9]*) RUN_SUFFIX="" ;; *) RUN_SUFFIX="_$RUN_NAME" ;; esac',
		// Failure categorized by stage: `reason` + `retriable` (unquoted JSON bool) → the client decides
		// the message and whether to retry. reading=invalid/non-retriable input; encoding=unsupported codec;
		// starting=capacity (the machine didn't start, retriable); everything else=internal, retriable.
		// It then exits with 1: a runner that sees 128 or more takes it for a crash nobody reported, and ffmpeg's own
		// codes are up there. That's how it exits when the report didn't get through, so the runner sends one.
		`notify_failure() { ec=$?; [ "$ec" -eq 0 ] && return 0; [ -n "$COMPLETED" ] && return 0; case "$STAGE" in reading) R=invalid_input; T=false ;; encoding) R=unsupported_codec; T=false ;; starting) R=capacity; T=true ;; *) R=internal; T=true ;; esac; if ${SEND_TERMINAL} "{\\"event\\":\\"transcode.failed\\",\\"videoId\\":\\"${options.videoId}\\",\\"error\\":\\"transcode failed at $STAGE (exit $ec)\\",\\"reason\\":\\"$R\\",\\"retriable\\":$T}"; then exit 1; fi; exit 255; }`,
		"trap notify_failure EXIT",
		"echo '[transcode] starting'",
		// /tmp/probe holds one frame per rendition (for the master's RESOLUTION); not uploaded.
		// Empty: on a machine that isn't new for each job, they'd have the files of the one before.
		`rm -rf /tmp/output /tmp/mp4 /tmp/storyboard ${WAITING_UPLOADS}`,
		"mkdir -p /tmp/output /tmp/probe /tmp/mp4 /tmp/storyboard",
		// L4: keyfile (16 bytes from KEY_B64) + keyinfo for ffmpeg. keyinfo line 1 = URI that gets
		// baked into the playlist (`$KEY_ID.key`, relative → resolves against the hls/ folder on delivery);
		// line 2 = local path to the keyfile ffmpeg uses to encrypt. Outside /tmp/output → not uploaded.
		...(options.encrypt
			? [
					'echo "$KEY_B64" | base64 -d > /tmp/enc.keyfile',
					`printf '%s\\n%s\\n' "$KEY_ID.key" "/tmp/enc.keyfile" > /tmp/enc.keyinfo`,
				]
			: []),
		"STAGE=downloading",
		// "Machine alive" heartbeat: the first progress event (phase=downloading) moves the video out of
		// "queued" within seconds, BEFORE downloading the input (which can take a while). Without this the
		// status takes ~as long as the download.
		`send_state "{\\"event\\":\\"transcode.progress\\",\\"videoId\\":\\"${options.videoId}\\",\\"currentSegment\\":0,\\"totalSegments\\":100,\\"phase\\":\\"downloading\\"}"`,
		'echo "[transcode] fetching input"',
		// Downloaded to /tmp/input, or streamed from the worker when the disk is short (input-script.ts).
		...inputScript(),
		// From here on a failure is about the file itself, not about getting it.
		"STAGE=reading",
		...durationScript(plan),
		sourceSizeScript(),
		`TOTAL_SEGMENTS=$(awk -v d="$DURATION" 'BEGIN { print int(d / ${SEGMENT_SECONDS}) + 1 }')`,
		`send_state "{\\"event\\":\\"transcode.started\\",\\"videoId\\":\\"${options.videoId}\\",\\"totalSegments\\":$TOTAL_SEGMENTS,\\"duration\\":$DURATION$SOURCE_SIZE}"`,

		// Complexity probe (per-title encode) BEFORE setup: the ffmpeg args read its `PT_*` values.
		"STAGE=probing",
		perTitleScript(plan),
		ladderSetup,
		"STAGE=encoding",
		...encodeProgressSetup(),
		'echo "[transcode] running ffmpeg hls encode"',
		// `set -f`: FF_OUTPUTS is expanded unquoted (intentional word-splitting) and carries a `*` in
		// -force_key_frames's `expr:` → without noglob the shell could expand it against the filesystem.
		"set -f",
		// Measurement: encode wall clock (ffmpeg only, no download/upload). × runner vCPU = vCPU-s.
		"ENCODE_START=$(date +%s)",
		`${ENCODE_ENV} ffmpeg -nostdin -progress /tmp/ffmpeg_progress ${INPUT_ARGS} $ENCODED_AT_ARGS $FF_OUTPUTS &`,
		"set +f",
		"FFMPEG_PID=$!",
		"while kill -0 $FFMPEG_PID 2>/dev/null; do",
		"  sleep 5",
		// Finished segments go up now and leave the disk (segment-upload-script.ts).
		"  upload_ready_segments",
		"  report_encode_progress",
		"done",
		"wait $FFMPEG_PID || encode_failed $?",
		"ENCODE_SECONDS=$(( $(date +%s) - ENCODE_START ))",
		// ffmpeg took the file: what fails from here on isn't its codec.
		"STAGE=packaging",
		"check_disk",
		...encodedDurationScript(),
		// Sanitize: these go raw into the event's JSON (number / slug), a weird env value shouldn't break it.
		'case "$TRANSCODE_CPUS" in ""|*[!0-9]*) TRANSCODE_CPUS=0 ;; esac',
		'case "$TRANSCODE_RUNNER" in ""|*[!a-z0-9-]*) TRANSCODE_RUNNER=unknown ;; esac',
		'echo "[transcode] encode took $ENCODE_SECONDS seconds on $TRANSCODE_CPUS vCPU ($TRANSCODE_RUNNER)"',
		...renditionsScript(),

		// The master's CODECS needs to know if the output has audio.
		hasAudioScript(plan),
		// Without an HLS ladder (MP4-only preset) there's no master to write.
		'if [ -n "$RENDITIONS" ]; then',
		'echo "[transcode] generating master playlist"',
		masterPlaylistScript(),
		"fi",
		storyboardVttScript(plan, `${storyboardPrefix}${STORYBOARD.vttFile}`),
		"STAGE=thumbnail",
		'echo "[transcode] generating poster and thumbnail"',
		// Poster and thumbnail are generated OUTSIDE /tmp/output so they upload to their own path (`thumbnails/…`,
		// where delivery serves them from) instead of sitting in the segment loop's hls/ folder.
		posterScript(plan),
		"STAGE=uploading",
		'echo "[transcode] uploading segments"',
		"CURRENT=0",
		// Counts the files to upload from hls/ (.ts segments + media playlists + master) and mp4/. Poster and
		// thumbnail upload separately to their own path. CURRENT and TOTAL line up with any plan.
		"TOTAL=$(ls /tmp/output/* /tmp/mp4/* 2>/dev/null | wc -l)",
		"upload_hls() {",
		'  FILENAME=$(basename "$1")',
		'  echo "[transcode] uploading $FILENAME ($(du -h "$1" | cut -f1))"',
		`  ${putOutput("$1", `${options.outputPrefix}$FILENAME`, "$2")}`,
		"  CURRENT=$((CURRENT + 1))",
		`  send_event "{\\"event\\":\\"transcode.progress\\",\\"videoId\\":\\"${options.videoId}\\",\\"currentSegment\\":$CURRENT,\\"totalSegments\\":$TOTAL,\\"phase\\":\\"uploading\\"}"`,
		"}",
		// Everything that nobody sees yet goes first: the HLS files carry the job's name, and a large MP4 only exists once its
		// upload is completed. A job that fails up to there leaves the video that was there before as it was.
		"for NAME in $RENDITIONS; do",
		'  for f in "/tmp/output/$NAME"_*.ts; do',
		'    if [ -e "$f" ]; then upload_hls "$f" video/mp2t; fi',
		"  done",
		'  upload_hls "/tmp/output/$NAME$RUN_SUFFIX.m3u8" application/vnd.apple.mpegurl',
		"done",
		// Standalone MP4s → `mp4/`: single PUT up to the threshold, multipart above it (a 200 MB hero doesn't fit in a
		// buffered PUT). A private one is encrypted at rest on either path and served with Range. Empty folder: the glob stays
		// literal.
		"for f in /tmp/mp4/*; do",
		'  [ -e "$f" ] || continue',
		`  send_asset "$f" "${mp4Prefix}$(basename "$f")" "video/mp4"`,
		"done",
		'echo "[transcode] uploading poster"',
		putOutput("/tmp/poster.jpg", posterKey, "image/jpeg"),
		// Thumbnail → its own path (`{visibility}/video/{id}/thumbnails/thumbnail.jpg`), with the propagated
		// binding override. Encrypted at rest if the policy requires it (it's a non-HLS private asset).
		'echo "[transcode] uploading thumbnail"',
		putOutput("/tmp/thumbnail.jpg", options.thumbnailKey, "image/jpeg"),
		// A list goes after every file it names, or it could name one that never gets there.
		storyboardUploadScript(plan, storyboardPrefix),
		"for f in /tmp/mp4/*; do",
		'  [ -e "$f" ] || continue',
		'  FILENAME=$(basename "$f")',
		'  echo "[transcode] uploading $FILENAME ($(du -h "$f" | cut -f1))"',
		`  publish_asset "$f" "${mp4Prefix}$FILENAME" "video/mp4"`,
		"  CURRENT=$((CURRENT + 1))",
		`  send_event "{\\"event\\":\\"transcode.progress\\",\\"videoId\\":\\"${options.videoId}\\",\\"currentSegment\\":$CURRENT,\\"totalSegments\\":$TOTAL,\\"phase\\":\\"uploading\\"}"`,
		"done",
		// The only HLS file with a fixed name: from here on, the video is the new one.
		'if [ -n "$RENDITIONS" ]; then upload_hls /tmp/output/playlist.m3u8 application/vnd.apple.mpegurl; fi',
		'echo "[transcode] sending completion"',
		// MP4-only preset: no playlist to announce.
		`PLAYLIST_KEY="${playlistKey}"`,
		'[ -n "$RENDITIONS" ] || PLAYLIST_KEY=""',
		`${SEND_TERMINAL} "{\\"event\\":\\"transcode.complete\\",\\"videoId\\":\\"${options.videoId}\\",\\"duration\\":$DURATION,\\"playlistKey\\":\\"$PLAYLIST_KEY\\",\\"thumbnailKey\\":\\"${options.thumbnailKey}\\",\\"storyboardKey\\":\\"$STORYBOARD_KEY\\",${encodeJson(plan)}${outputsReportJson(plan, posterKey)}}"`,
		"COMPLETED=1",
		'echo "[transcode] done"',
	].join("\n");
}
