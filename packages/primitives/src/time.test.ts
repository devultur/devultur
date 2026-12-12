import { describe, expect, it } from "vitest";
import { formatTime } from "./time";

describe("formatTime", () => {
	it("writes minutes and seconds, and hours past an hour", () => {
		expect(formatTime(0)).toBe("0:00");
		expect(formatTime(65)).toBe("1:05");
		expect(formatTime(599.9)).toBe("9:59");
		expect(formatTime(3661)).toBe("1:01:01");
	});

	it("writes 0:00 for a time that isn't one, like an unknown or endless duration", () => {
		expect(formatTime(Number.NaN)).toBe("0:00");
		expect(formatTime(Number.POSITIVE_INFINITY)).toBe("0:00");
	});
});
