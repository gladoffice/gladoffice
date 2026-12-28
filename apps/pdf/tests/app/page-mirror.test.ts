// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createMirror, type MirrorRequest } from '@/engine/pdfium/mirror';
import { makeFixture } from '../engine/helpers/fixtures';

/** What the fake worker was asked, and whether it is still running. */
const worker = { created: 0, terminated: 0, requests: [] as MirrorRequest[] };
let idle: (() => void)[] = [];

/** A Worker that runs `mirror.ts` in this thread, answering in order and asynchronously. */
class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  private mirror = createMirror();
  private queue = Promise.resolve();
  constructor() {
    worker.created++;
  }
  postMessage({ id, request }: { id: number; request: MirrorRequest }) {
    worker.requests.push(request);
    this.queue = this.queue.then(async () => {
      try {
        const { value } = await this.mirror.handle(request);
        this.onmessage?.({ data: { id, value } } as MessageEvent);
      } catch (error) {
        this.onmessage?.({ data: { id, error: String(error) } } as MessageEvent);
      }
    });
  }
  terminate() {
    worker.terminated++;
    this.mirror.dispose();
  }
}

const sent = (type: MirrorRequest['type'], page?: number) =>
  worker.requests.filter(
    (request) =>
      request.type === type && (page === undefined || ('page' in request && request.page === page)),
  ).length;

async function load() {
  // after vi.resetModules, so that the modules loaded next get the WASM file
  await import('../engine/helpers/pdfium');
  const { documentStore } = await import('@/app/stores/documentStore');
  const mirror = await import('@/app/render/pageMirror');
  const { renderPage } = await import('@/engine/pdfium/render');
  return { documentStore, renderPage, ...mirror };
}

/** The page goes idle: the worker's client loads and the worker starts. */
async function startWorker() {
  expect(idle).toHaveLength(1);
  idle[0]!();
  await vi.waitFor(() => expect(worker.created).toBe(1));
}

beforeEach(() => {
  vi.resetModules();
  Object.assign(worker, { created: 0, terminated: 0, requests: [] });
  idle = [];
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('requestIdleCallback', (callback: () => void) => idle.push(callback));
  vi.stubGlobal('cancelIdleCallback', () => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('PDF pages are drawn on the page thread until the worker starts, then in the worker', async () => {
  const { documentStore, renderPage, renderPageBitmap, searchPageHits } = await load();
  await documentStore.getState().openBytes({ name: 'a.pdf', bytes: await makeFixture('text') });
  const doc = documentStore.getState().doc!;

  const early = await renderPageBitmap(doc, 0, 0.25);
  expect(worker.created).toBe(0);
  expect(early.width).toBe(renderPage(doc, 0, { scale: 0.25 }).width);

  expect(idle).toHaveLength(1);
  await startWorker();
  expect(worker.created).toBe(1);
  expect(sent('open')).toBe(1);
  const drawn = await renderPageBitmap(doc, 0, 0.25);
  expect(sent('render', 0)).toBe(1);
  expect(Buffer.from(drawn.data).equals(Buffer.from(early.data))).toBe(true);
  const hits = await searchPageHits(doc, 0, 'true', {});
  expect(sent('search', 0)).toBe(1);
  expect(hits).toHaveLength(1);
  documentStore.getState().close();
});

it('a page changed in place is drawn on the page thread until the next installed document', async () => {
  const { documentStore, renderPageBitmap, searchPageHits } = await load();
  await documentStore
    .getState()
    .openBytes({ name: 'b.pdf', bytes: await makeFixture('two-pages') });
  await startWorker();
  const doc = documentStore.getState().doc!;

  // an edit-mode edit changes the page in place and moves only its revision
  documentStore.getState().markPageChanged(0);
  await renderPageBitmap(doc, 0, 0.25);
  await searchPageHits(doc, 0, 'x', {});
  expect(sent('render', 0)).toBe(0);
  expect(sent('search', 0)).toBe(0);
  await renderPageBitmap(doc, 1, 0.25);
  expect(sent('render', 1)).toBe(1);

  // an operation installs new bytes: the worker reopens them and draws every page again
  await documentStore.getState().replaceBytes(await makeFixture('two-pages'));
  const next = documentStore.getState().doc!;
  expect(sent('open')).toBe(2);
  await renderPageBitmap(next, 0, 0.25);
  expect(sent('render', 0)).toBe(1);
  documentStore.getState().close();
});

it("a new document reopens the worker's copy and closing stops the worker", async () => {
  const { documentStore, renderPageBitmap } = await load();
  await documentStore.getState().openBytes({ name: 'c.pdf', bytes: await makeFixture('text') });
  await startWorker();
  await documentStore.getState().openBytes({ name: 'd.pdf', bytes: await makeFixture('rect') });
  const doc = documentStore.getState().doc!;
  expect(sent('open')).toBe(2);
  // the request after the second open reaches the second copy
  const drawn = await renderPageBitmap(doc, 0, 0.25);
  expect(sent('render', 0)).toBe(1);
  expect(drawn.data.some((value, index) => index % 4 === 1 && value === 0)).toBe(true);
  documentStore.getState().close();
  expect(worker.terminated).toBe(1);
  expect(worker.created).toBe(1);
});

it('the next version of a file of 100 MB or more gets a new worker, which draws it', async () => {
  const { documentStore, renderPageBitmap } = await load();
  // blanks between the trailer and the line that says where the objects are
  const small = Buffer.from(await makeFixture('text'));
  const end = small.lastIndexOf('startxref');
  const bytes = new Uint8Array(small.length + 100_000_000).fill(32);
  bytes.set(small.subarray(0, end));
  bytes.set(small.subarray(end), end + 100_000_000);
  await documentStore.getState().openBytes({ name: 'l.pdf', bytes: await makeFixture('text') });
  await startWorker();
  await documentStore.getState().replaceBytes(await makeFixture('text'));
  expect(worker.created).toBe(1);
  await documentStore.getState().replaceBytes(bytes);
  expect(worker).toMatchObject({ created: 2, terminated: 1 });
  await renderPageBitmap(documentStore.getState().doc!, 0, 0.25);
  expect(sent('render', 0)).toBe(1);
  documentStore.getState().close();
});

it("PDF OCR renders in the worker's copy of the open document", async () => {
  const { documentStore, openDocumentWorker } = await load();
  const { workerOcrRenderer } = await import('@/engine/ocr/rasterClient');
  await documentStore.getState().openBytes({ name: 'e.pdf', bytes: await makeFixture('text') });
  // OCR before the idle start starts the worker at once
  const shared = await openDocumentWorker();
  expect(worker.created).toBe(1);
  expect(shared?.slot).toBe('view');
  const raster = await workerOcrRenderer(shared!.worker, shared!.slot!).render(0, 72, 0);
  expect([raster.width, raster.height]).toEqual([595, 842]);
  expect(sent('ocrRaster', 0)).toBe(1);
  expect(sent('open')).toBe(1);
  // a page changed in place: OCR needs a copy of its own, in the same worker
  documentStore.getState().markPageChanged(0);
  expect((await openDocumentWorker())?.slot).toBeNull();
  documentStore.getState().close();
});
