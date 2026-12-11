// The file as a Blob for the upload, read from disk part by part (bounded memory). `fs.openAsBlob` does that, but it
// gets the size of a file over 4 GiB wrong (Node 20 to 26 report it modulo 4 GiB), and the upload then sent only that
// much: a 4.5 GB file went up as 217 MB, with no error. Past 4 GiB each slice is read from disk instead. Node modules
// are imported inside so `@devultur/server` keeps loading in edge runtimes.

/** Opens `filePath` as a Blob whose `size` is the file's real size. */
export async function openFileBlob(filePath: string, type: string): Promise<Blob> {
	const { openAsBlob, statSync } = await import("node:fs");
	const blob = await openAsBlob(filePath, { type });
	const { size } = statSync(filePath);
	if (blob.size === size) return blob;
	return await rangeReadingBlob(filePath, size, type);
}

/**
 * What the multipart upload uses of a Blob (`size`, `type`, `slice`), each slice read from disk when it's taken. A
 * file this large always goes up in parts, so the whole object is never sent as a body. The read is synchronous:
 * one part (16 MB) at a time, while the previous parts are in flight.
 */
async function rangeReadingBlob(filePath: string, size: number, type: string): Promise<Blob> {
	const { closeSync, openSync, readSync } = await import("node:fs");
	const slice = (start = 0, end = size): Blob => {
		const from = Math.max(0, Math.min(start, size));
		const length = Math.max(0, Math.min(end, size) - from);
		const bytes = Buffer.alloc(length);
		const descriptor = openSync(filePath, "r");
		try {
			for (let read = 0; read < length; ) {
				const bytesRead = readSync(descriptor, bytes, read, length - read, from + read);
				if (bytesRead === 0) throw new Error(`${filePath} got shorter while it was being uploaded`);
				read += bytesRead;
			}
		} finally {
			closeSync(descriptor);
		}
		return new Blob([bytes], { type });
	};
	return { size, type, slice } as unknown as Blob;
}
