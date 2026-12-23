/// <reference types="node" />
// The length a job reports, which is what an app charges and allows by. A header can leave it out or lie.
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { measureFunction } from "./duration-script";
import { runJob } from "./job-test-harness";

/** What `ffprobe` prints for one packet a second, from `start` on. */
const packets = (seconds: number, { start = 0, type = "video,0", flags = "K__" } = {}) =>
	Array.from({ length: seconds }, (_, index) => `${type},${start + index},${start + index},1.000000,${flags}\n`).join(
		"",
	);

/** Runs `measure_source` on those packets. */
function measure(lines: string, tail = 1, stripAudio = false): string {
	const ffprobe = `ffprobe() { echo "$*" >&2; printf '${lines.replaceAll("\n", "\\n")}'; }`;
	const script = `${ffprobe}\n${measureFunction({ stripAudio })}\nmeasure_source ${tail}`;
	return execFileSync("sh", ["-c", script], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
}

describe("measure_source", () => {
	it("adds up the time between the packets, with the last one", () => {
		expect(measure(packets(40))).toBe("40.000");
		expect(measure(packets(40, { start: 3600 }))).toBe("40.000");
		// A screen recording that shows the same frame for half a minute.
		expect(measure("video,0,0,0,0.1,K__\nvideo,0,30,30,0.1,___\n")).toBe("30.100");
	});

	it("goes on where it was when the clock goes back: several recordings joined", () => {
		expect(measure(packets(40) + packets(40) + packets(40))).toBe("120.000");
	});

	it("leaves out what the file cut from the video", () => {
		expect(measure(packets(5) + packets(55, { start: 5, flags: "KD_" }))).toBe("5.000");
	});

	it("takes the longest of the first video and the first audio, the ones the job encodes", () => {
		const audio = packets(50, { type: "audio,1" });
		const others =
			packets(90, { type: "audio,2" }) + packets(90, { type: "video,3" }) + packets(90, { type: "data,4" });
		expect(measure(others + packets(40) + audio)).toBe("50.000");
	});

	it("reads a packet without a decoding time by the time it's shown, and none without both", () => {
		expect(measure("video,0,0,N/A,1,K__\nvideo,0,1,N/A,1,___\nvideo,0,N/A,N/A,1,___\n")).toBe("2.000");
		expect(measure("video,0,N/A,N/A,0.04,K__\n")).toBe("0.000");
	});

	it("says when the last packet starts, to compare with what ffmpeg encoded", () => {
		expect(measure(packets(40), 0)).toBe("39.000");
	});

	it("only looks at the video when the plan strips the audio", () => {
		expect(measureFunction({ stripAudio: true })).toContain("-select_streams v:0 ");
		expect(measureFunction({ stripAudio: false })).not.toContain("-select_streams");
	});
});

const STREAMED = { STREAM_ABOVE_BYTES: "1" };

/** The lengths a job reports when it starts and when it ends. */
async function durationsOf(env: Record<string, string>) {
	const { events, terminal } = await runJob({ env });
	const started = events.find(({ event }) => event === "transcode.started");
	return [started?.duration, terminal[0]?.event === "transcode.complete" ? terminal[0].duration : terminal[0]];
}

describe.concurrent("the length a job reports", () => {
	it("is the header's when the packets agree, or have no times", async () => {
		expect(await durationsOf({ FAKE_HEADER: "10.5", FAKE_PACKETS: packets(10) })).toEqual([10.5, 10.5]);
		expect(await durationsOf({ FAKE_HEADER: "10.5" })).toEqual([10.5, 10.5]);
	});

	it.each([
		["says less", "1.0"],
		["says more", "3600"],
		["doesn't say", "N/A"],
		["is empty", ""],
	])("is the packets' when the header %s", async (_name, header) => {
		const env = { FAKE_HEADER: header, FAKE_PACKETS: packets(40), FAKE_ENCODED_US: "39985000" };
		expect(await durationsOf(env)).toEqual([40, 40]);
	});

	it("is the header's for a streamed source, which measuring would download again", async () => {
		const env = { ...STREAMED, FAKE_HEADER: "40", FAKE_PACKETS: packets(20), FAKE_ENCODED_US: "39985000" };
		expect(await durationsOf(env)).toEqual([40, 40]);
	});

	it("is the packets' for a streamed source whose header doesn't say", async () => {
		const env = { ...STREAMED, FAKE_HEADER: "N/A", FAKE_PACKETS: packets(40), FAKE_ENCODED_US: "39985000" };
		expect(await durationsOf(env)).toEqual([40, 40]);
	});

	it("ends up being what ffmpeg encoded", async () => {
		const env = { FAKE_HEADER: "40", FAKE_PACKETS: packets(40), FAKE_ENCODED_US: "25000000" };
		expect(await durationsOf(env)).toEqual([40, 25]);
		expect(await durationsOf({ ...STREAMED, FAKE_HEADER: "1", FAKE_ENCODED_US: "25000000" })).toEqual([1, 25]);
	});

	it("makes the source invalid when nothing says it", async () => {
		const failed = expect.objectContaining({ event: "transcode.failed", reason: "invalid_input", retriable: false });
		expect(await durationsOf({ FAKE_HEADER: "N/A" })).toEqual([undefined, failed]);
	});
});

// What ffmpeg logs when the worker stops sending the source. It says the same when it comes back.
const LOST_SOURCE = "[http @ 0x1] Will reconnect at 84330962 in 0 second(s), error=I/O error.";
const INTERRUPTED = { ...STREAMED, FAKE_LOG: LOST_SOURCE };

describe.concurrent("an encode that ends early, although ffmpeg exits with 0", () => {
	it("fails when the source stopped arriving, even near its end, and is worth another try", async () => {
		const env = { ...INTERRUPTED, FAKE_HEADER: "40", FAKE_PACKETS: packets(40), FAKE_ENCODED_US: "37900000" };
		const { terminal, uploaded } = await runJob({ env });
		expect(terminal).toMatchObject([{ event: "transcode.failed", reason: "internal", retriable: true }]);
		expect(terminal[0]?.error).toContain("at downloading");
		expect([...uploaded.keys()].filter((path) => !path.endsWith(".ts"))).toEqual([]);
	});

	it("fails too when the source can't be read anymore", async () => {
		const env = { ...INTERRUPTED, FAKE_HEADER: "40", FAKE_ENCODED_US: "20300000" };
		expect((await runJob({ env })).terminal).toMatchObject([{ reason: "internal", retriable: true }]);
	});

	it("fails too when it always stops at the same place", async () => {
		const env = { ...INTERRUPTED, FAKE_MEASURE_LOG: LOST_SOURCE, FAKE_HEADER: "40", FAKE_ENCODED_US: "20300000" };
		const { terminal } = await runJob({ env: { ...env, FAKE_PACKETS: packets(21) } });
		expect(terminal).toMatchObject([{ reason: "internal", retriable: true }]);
	});

	it("is fine when the source came back, without reading it again", async () => {
		const env = { ...INTERRUPTED, FAKE_HEADER: "40", FAKE_ENCODED_US: "39900000" };
		expect(await durationsOf(env)).toEqual([40, 40]);
	});

	it("is fine when it was the header that said too much", async () => {
		const env = { FAKE_HEADER: "40", FAKE_ENCODED_US: "20300000" };
		expect(await durationsOf({ ...STREAMED, ...env })).toEqual([40, 20.3]);
		expect(await durationsOf({ ...INTERRUPTED, ...env, FAKE_PACKETS: packets(21) })).toEqual([40, 20.3]);
	});

	it("fails when there was nothing to encode", async () => {
		const { terminal } = await runJob({ env: { FAKE_ENCODED_US: "N/A" } });
		expect(terminal).toMatchObject([{ reason: "unsupported_codec", retriable: false }]);
	});
});
