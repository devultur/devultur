// Knowing how a download ended: a body that goes out as it is, and a promise of what went out of it.

/** What went out of a body. */
export interface BodyOutcome {
	/** Every byte the answer promised went out. */
	isComplete: boolean;
	/** Missing when a body too large to count was cut. */
	bytesSent?: number;
}

/**
 * Up to here a body is counted chunk by chunk, which takes some milliseconds of CPU per MB. Above, a Worker could run out
 * of CPU and cut the download, so the runtime moves the bytes itself and only says whether they all went out.
 */
export const MAX_COUNTED_BYTES = 512 * 1024 * 1024;

type ByteStream = ReadableStream<Uint8Array>;

function counted(body: ByteStream, length: number, settle: (outcome: BodyOutcome) => void): ByteStream {
	const reader = body.getReader();
	let bytesSent = 0;
	const onSettled = () => settle({ isComplete: bytesSent === length, bytesSent });
	return new ReadableStream<Uint8Array>(
		{
			async pull(controller) {
				try {
					const { done, value } = await reader.read();
					if (done) {
						onSettled();
						controller.close();
						return;
					}
					bytesSent += value.byteLength;
					controller.enqueue(value);
				} catch (error) {
					onSettled();
					controller.error(error);
				}
			},
			cancel(reason) {
				onSettled();
				return reader.cancel(reason);
			},
		},
		// Reads only what the client takes: nothing is buffered, and what was read is what went out.
		{ highWaterMark: 0 },
	);
}

/** What `FixedLengthStream` does with a stream that ends early, for the tests in Node. */
function checkedStream(length: number): TransformStream<Uint8Array, Uint8Array> {
	let passed = 0;
	return new TransformStream({
		transform(chunk, controller) {
			passed += chunk.byteLength;
			controller.enqueue(chunk);
		},
		flush() {
			if (passed !== length) throw new TypeError(`The stream ended after ${passed} of ${length} bytes`);
		},
	});
}

/** `FixedLengthStream`, which only Workers have, keeps the `Content-Length` of a stream that JavaScript made. */
const lengthStream = (length: number): TransformStream<Uint8Array, Uint8Array> =>
	typeof FixedLengthStream === "undefined" ? checkedStream(length) : new FixedLengthStream(length);

export interface SettledBodyOptions {
	/** Length of `body`, in bytes. */
	length: number;
	/**
	 * `body` comes straight from R2. One that JavaScript made (a decrypted file) is counted at any size: Workers can't
	 * pipe one of their transform streams into another, so the runtime couldn't move it by itself.
	 */
	isFromR2: boolean;
	maxCountedBytes?: number;
}

/** `body`, and how it ends. Reading it is up to the caller: `settled` waits for that. */
export function settledBody(
	body: ByteStream,
	{ length, isFromR2, maxCountedBytes = MAX_COUNTED_BYTES }: SettledBodyOptions,
): { body: ByteStream; settled: Promise<BodyOutcome> } {
	if (isFromR2 && length > maxCountedBytes) {
		const { readable, writable } = lengthStream(length);
		const settled = body.pipeTo(writable).then(
			() => ({ isComplete: true, bytesSent: length }),
			(error) => {
				// The client left, or something broke: only the message tells which.
				console.warn(`[media-webhook] a download of ${length} bytes was cut:`, error);
				return { isComplete: false };
			},
		);
		return { body: readable, settled };
	}
	let settle: (outcome: BodyOutcome) => void = () => {};
	const settled = new Promise<BodyOutcome>((resolve) => {
		settle = resolve;
	});
	return { body: counted(body, length, settle).pipeThrough(lengthStream(length)), settled };
}
