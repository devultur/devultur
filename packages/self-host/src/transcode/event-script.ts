// The events a job reports to the worker, which passes them on to the app and answers once the app did.
import { JOB_TICKET_HEADER } from "./job-ticket";
import { curlWaiting } from "./upload-script";

// Every callback carries the shared secret → the webhook rejects POSTs not originated by this machine; and the
// job's signed ticket (job-ticket.ts) → the webhook knows which job it belongs to.
const POST = `-X POST "$CALLBACK_URL" -H "Content-Type: application/json" -H "Authorization: Bearer $CALLBACK_SECRET" -H "${JOB_TICKET_HEADER}: $JOB_TICKET"`;

/** curl's exit code for an answer that didn't come in time. */
const TIMED_OUT = 28;

/**
 * Sends one of the events that end a job, `transcode.complete` or `transcode.failed`: the app relies on receiving one, or
 * the video stays "transcoding". An app can take minutes to answer it. Consumers treat them as idempotent per videoId →
 * sending one again because its answer got lost doesn't duplicate effects.
 */
export const SEND_TERMINAL = "retry 5 3 post_event 600";

/** Shell that defines `send_event <json>`, `send_state <json>` and what `SEND_TERMINAL` needs. */
export function eventFunctions(): string {
	return [
		// Progress is only informative: an event that doesn't get through never stops the job, nor holds it back.
		`send_event() { curl -sS --max-time 10 ${POST} -d "$1" > /dev/null || true; }`,
		// `post_event <seconds> <json>` waits that long for the answer. If it doesn't come, the worker has the event and the app
		// is taking its time: sending it again would repeat it, and a failure after it would contradict it.
		"post_event() {",
		"  POST_EXIT=0",
		`  SENT_BYTES=$(${curlWaiting('"$1"')} --connect-timeout 60 -o /dev/null -w "%{size_upload}" ${POST} -d "$2") || POST_EXIT=$?`,
		`  if [ "$POST_EXIT" -eq ${TIMED_OUT} ] && [ "\${SENT_BYTES%%.*}" -gt 0 ]; then return 0; fi`,
		'  return "$POST_EXIT"',
		"}",
		// These two change what the app knows (the video left the queue, and how long it is): worth sending again, but not
		// worth the job.
		'send_state() { retry 3 2 post_event 60 "$1" || true; }',
	].join("\n");
}
