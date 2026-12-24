// Knowing how a download ended: a body that goes out as it is, and a promise of what went out of it.

/** What went out of a body. */
export interface BodyOutcome {
	isComplete: boolean;
	/** Missing when a body too large to count was cut. */
	bytesSent?: number;
}

/**
 * Up to here a body is counted chunk by chunk, which takes about 16 ms of CPU per MB. Above, a Worker could run out of
 * CPU and cut the download, so the runtime moves the bytes itself and only says whether they all went out.
 */
export const MAX_COUNTED_BYTES = 512 * 1024 * 1024;

type ByteStream = ReadableStream<Uint8Array>;

function counted(body: ByteStream, onSettled: (outcome: Required<BodyOutcome>) => void): ByteStream {
	const reader = body.getReader();
	let bytesSent = 0;
	return new ReadableStream<Uint8Array>(
		{
			async pull(controller) {
				try {
					const { done, value } = await reader.read();
					if (done) {
						onSettled({ isComplete: true, bytesSent });
						controller.close();
						return;
					}
					bytesSent += value.byteLength;
					controller.enqueue(value);
				} catch (error) {
					onSettled({ isComplete: false, bytesSent });
					controller.error(error);
				}
			},
			cancel(reason) {
				onSettled({ isComplete: false, bytesSent });
				return reader.cancel(reason);
			},
		},
		// Reads only what the client takes: nothing is buffered, and what was read is what went out.
		{ highWaterMark: 0 },
	);
}

/** `FixedLengthStream`, which only Workers have, keeps the `Content-Length` of a stream that JavaScript made. */
const lengthStream = (length: number): TransformStream<Uint8Array, Uint8Array> =>
	typeof FixedLengthStream === "undefined" ? new TransformStream() : new FixedLengthStream(length);

/** `body`, `length` bytes long, and how it ends. Reading it is up to the caller: `settled` waits for that. */
export function settledBody(
	body: ByteStream,
	length: number,
	maxCountedBytes = MAX_COUNTED_BYTES,
): { body: ByteStream; settled: Promise<BodyOutcome> } {
	if (length > maxCountedBytes) {
		const { readable, writable } = lengthStream(length);
		const settled = body.pipeTo(writable).then(
			() => ({ isComplete: true, bytesSent: length }),
			() => ({ isComplete: false }),
		);
		return { body: readable, settled };
	}
	let settle: (outcome: BodyOutcome) => void = () => {};
	const settled = new Promise<BodyOutcome>((resolve) => {
		settle = resolve;
	});
	return { body: counted(body, settle).pipeThrough(lengthStream(length)), settled };
}
