// Test doubles shared by the pdf.js preview tests. Not an entry point: never bundled.
import { act, waitFor } from "@testing-library/react";
import { expect, type Mock, vi } from "vitest";
import type { PdfjsModule, PdfRenderTask } from "./pdf-render";

export interface FakePdfjsOptions {
	pageCount?: number;
	/** Renders never settle, so unmounting has a task to cancel. */
	isRenderPending?: boolean;
	failure?: Error;
	/** The decoder that every page's image needs. pdf.js asks for it while it draws, and ignores a failure. */
	decoder?: string;
}

type DecoderFactory = new () => { fetch(file: { kind: string; filename: string }): Promise<Uint8Array> };

export interface FakePdfjs {
	pdfjs: PdfjsModule;
	getDocument: Mock<(source: { data: Uint8Array }) => unknown>;
	getPage: Mock<(pageNumber: number) => Promise<unknown>>;
	destroy: Mock<() => Promise<void>>;
	renderTasks: Array<PdfRenderTask & { cancel: Mock }>;
	/** Asks the last document's options for `decoder`, as a page drawn now would. */
	decode: () => Promise<void>;
}

export function fakePdfjs(options: FakePdfjsOptions = {}): FakePdfjs {
	const { pageCount = 3, isRenderPending = false, failure, decoder } = options;
	let Factory: DecoderFactory | undefined;
	const decode = async () => {
		if (decoder && Factory) await new Factory().fetch({ kind: "wasmUrl", filename: decoder }).catch(() => {});
	};
	const renderTasks: Array<PdfRenderTask & { cancel: Mock }> = [];
	const destroy = vi.fn(async () => {});
	const getPage = vi.fn(async (pageNumber: number) => ({
		getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
		render: () => {
			const task = { promise: isRenderPending ? new Promise<void>(() => {}) : decode(), cancel: vi.fn() };
			renderTasks.push(task);
			return task;
		},
		getTextContent: async () => ({ items: [{ str: `Text of page ${pageNumber}` }] }),
		cleanup: vi.fn(),
	}));
	const getDocument = vi.fn((source: { data: Uint8Array; BinaryDataFactory?: DecoderFactory }) => {
		Factory = source.BinaryDataFactory;
		return {
			promise: failure ? Promise.reject(failure) : Promise.resolve({ numPages: pageCount, getPage }),
			destroy,
		};
	});
	const pdfjs: PdfjsModule = { GlobalWorkerOptions: { workerSrc: "" }, getDocument };
	return { pdfjs, getDocument, getPage, destroy, renderTasks, decode };
}

// Records observers so a test decides when an element scrolls into view.
export function stubIntersectionObserver() {
	const observers: Array<{ callback: IntersectionObserverCallback; elements: Element[] }> = [];
	class FakeIntersectionObserver {
		private readonly record: { callback: IntersectionObserverCallback; elements: Element[] };
		constructor(callback: IntersectionObserverCallback) {
			this.record = { callback, elements: [] };
			observers.push(this.record);
		}
		observe(element: Element) {
			this.record.elements.push(element);
		}
		disconnect() {
			this.record.elements = [];
		}
	}
	vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
	/** Everything observed comes into view. Waits for it to be observed: an effect does it, maybe after the page is there. */
	const scrollIntoView = async () => {
		await waitFor(() => expect(observers.some(({ elements }) => elements.length > 0)).toBe(true));
		act(() => {
			for (const { callback, elements } of observers) {
				const entries = elements.map((target) => ({ target, isIntersecting: true }));
				if (entries.length) callback(entries as never, {} as never);
			}
		});
	};
	return { scrollIntoView };
}
