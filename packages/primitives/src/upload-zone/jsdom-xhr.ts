// For tests: an XMLHttpRequest the test drives. Each PUT waits until the test reports its progress and finishes it.
export class DrivenXhr extends EventTarget {
	static sent: DrivenXhr[] = [];
	readonly upload = new EventTarget();
	status = 0;
	responseText = "";
	url = "";
	body: Blob | null = null;
	isAborted = false;

	open(_method: string, url: string) {
		this.url = url;
	}
	setRequestHeader() {}

	send(body: Blob) {
		this.body = body;
		DrivenXhr.sent.push(this);
	}

	abort() {
		this.isAborted = true;
		this.dispatchEvent(new Event("abort"));
	}

	progress(fraction: number) {
		const total = this.body?.size ?? 0;
		this.upload.dispatchEvent(
			new ProgressEvent("progress", { lengthComputable: true, loaded: total * fraction, total }),
		);
	}

	finish(status = 200) {
		this.status = status;
		this.responseText = "{}";
		this.dispatchEvent(new Event("load"));
	}
}

/** Lets the awaits between a URL and its PUT settle. */
export const flush = async () => {
	for (let turn = 0; turn < 5; turn++) await Promise.resolve();
};
