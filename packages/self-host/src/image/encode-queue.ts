// An isolate serves concurrent requests and the memory budget is PER isolate: two 4 MP decodes at the same time don't
// fit. So encodes take turns (an in-memory queue on the isolate); other requests keep going without waiting.
//
// When a visitor leaves, what their request was waiting for never settles, and everything behind it in the queue would
// wait forever. So a turn doesn't wait for I/O. A bundle that keeps the codecs' `import()` as separate files (wrangler's
// inlines them) does wait for those: the media route keeps the work going with `waitUntil`, for as long as the runtime
// allows. A queue longer than that can still lose a turn: whoever waits that long gives up, and the next encode starts
// another queue.

/** How long the runtime keeps a request's work going once its visitor leaves (`waitUntil`). */
export const MAX_ABANDONED_MS = 30_000;

let queue: Promise<unknown> = Promise.resolve();
let lastTurnAt = 0;

/** Runs `task` once every encode asked for before it has ended. Rejects if its turn takes more than `MAX_ABANDONED_MS`. */
export function inTurn<T>(task: () => Promise<T>): Promise<T> {
	const hasStalled = Date.now() - lastTurnAt >= MAX_ABANDONED_MS;
	if (hasStalled) {
		queue = Promise.resolve();
		lastTurnAt = Date.now();
	}
	let hasGivenUp = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const tooLong = new Promise<never>((_resolve, reject) => {
		timer = setTimeout(() => {
			hasGivenUp = true;
			reject(new Error("its turn to encode never came"));
		}, MAX_ABANDONED_MS);
	});
	const turn = () => {
		if (hasGivenUp) return tooLong;
		clearTimeout(timer);
		lastTurnAt = Date.now();
		return task();
	};
	const run = queue.then(turn);
	queue = run.catch(() => undefined);
	return Promise.race([run, tooLong]);
}
