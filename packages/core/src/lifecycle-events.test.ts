import { describe, expect, it } from "vitest";
import {
	createWebhookEvent,
	isMediaLifecycleEvent,
	isNewerEvent,
	isWebhookEvent,
	isWebhookTestEvent,
} from "./lifecycle-events";

describe("isNewerEvent", () => {
	const at = "2030-01-01T00:00:01.000Z";

	it("orders by occurredAt", () => {
		expect(isNewerEvent({ occurredAt: "2030-01-01T00:00:02Z", id: "evt_a" }, { occurredAt: at, id: "evt_b" })).toBe(
			true,
		);
		expect(isNewerEvent({ occurredAt: "2030-01-01T00:00:00Z", id: "evt_c" }, { occurredAt: at, id: "evt_b" })).toBe(
			false,
		);
		expect(isNewerEvent({ occurredAt: at, id: "evt_a" }, undefined)).toBe(true);
	});

	it("breaks a tie by id, the same way in either arrival order", () => {
		const first = { occurredAt: at, id: "evt_1" };
		const second = { occurredAt: at, id: "evt_2" };

		expect(isNewerEvent(second, first)).toBe(true);
		expect(isNewerEvent(first, second)).toBe(false);
		expect(isNewerEvent(first, first)).toBe(false);
	});

	it("takes a tie as newer when the last one's id isn't known", () => {
		expect(isNewerEvent({ occurredAt: at, id: "evt_1" }, at)).toBe(true);
	});
});

describe("webhook.test", () => {
	it("is an envelope with empty data, apart from the lifecycle events", () => {
		const event = createWebhookEvent("webhook.test", {});

		expect(event).toMatchObject({ id: expect.stringMatching(/^evt_/), type: "webhook.test", apiVersion: 1, data: {} });
		expect(isWebhookEvent(event)).toBe(true);
		expect(isWebhookTestEvent(event)).toBe(true);
		expect(isMediaLifecycleEvent(event)).toBe(false);
	});

	it("tells only a whole webhook.test envelope apart", () => {
		const deleted = createWebhookEvent("media.deleted", {
			key: "public/image/img1/a.jpg",
			mediaId: "img1",
			kind: "image",
			visibility: "public",
			reason: "api",
		});

		expect(isWebhookTestEvent(deleted)).toBe(false);
		expect(isWebhookTestEvent({ type: "webhook.test" })).toBe(false);
	});
});
