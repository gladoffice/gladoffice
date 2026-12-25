// SPDX-License-Identifier: Apache-2.0
// Redactions run in the PDFium worker (docs/spec/editors/pdf.md, Operations by name). That they have
// the bytes of the page: redaction-gone.test.ts and redaction-remainder.test.ts.
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FakePdfiumWorker, sameId, stubPdfiumWorker } from './helpers/pdfium-worker';
import { textPdf } from './helpers/agent-ops';
import { PdfAgentFailure } from '@/app/ai/agent-failure';
import { executePdfRedaction } from '@/app/ai/text-executor';
import { operate } from '@/app/document/operations';
import { protectActions } from '@/app/protect/protectActions';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { uiStore } from '@/app/stores/uiStore';
import { initI18n, t } from '@/app/i18n.svelte';
import { PdfError } from '@/engine/errors';
import { extractPageText } from '@/engine/pdfium/text';
import { searchPage } from '@/engine/pdfium/textsel';
import { encodeJpegInBrowser } from '@/engine/text/util/jpegEncoder';

beforeEach(async () => {
  stubPdfiumWorker();
  await initI18n();
  // small: how long a redaction takes is not in the size of the file
  await documentStore.getState().openBytes({ name: 'a.pdf', bytes: await textPdf() });
});
afterEach(() => {
  documentStore.getState().close();
  uiStore.setState({ errorDialog: null });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const bytesNow = () => documentStore.getState().file!.bytes;
const text = (page: number) => extractPageText(documentStore.getState().doc!, page);
const phrase = (page: number, find: string) => ({ index: page - 1, find, replacement: '' });
const mark = () =>
  protectActions.markText(0, searchPage(documentStore.getState().doc!, 0, 'Page one')[0]!.rects);
const kinds = {
  redact: () => protectActions.applyRedactions(false),
  redactTexts: () => executePdfRedaction([phrase(1, 'Page one')], { assertCurrent() {} }),
};
/** Asks for a redaction and stops it as the worker begins. */
async function begin<T>(ask: () => Promise<T>) {
  const started = vi.fn();
  FakePdfiumWorker.hold = started;
  const done = ask();
  done.catch(() => {});
  await vi.waitFor(() => expect(started).toHaveBeenCalled());
  FakePdfiumWorker.hold = null;
  return { done, worker: FakePdfiumWorker.last! };
}

it.each(['redact', 'redactTexts'] as const)(
  '%s ends with a message when its worker dies, is short of memory or says nothing for five minutes, and leaves the document as it was',
  async (name) => {
    if (name === 'redact') await mark();
    const bytes = bytesNow();
    const steps = historyStore.getState().past.length;
    const ended = (message: string) => {
      expect(uiStore.getState()).toMatchObject({ busy: null, errorDialog: { message } });
      uiStore.setState({ errorDialog: null });
      expect(bytesNow()).toBe(bytes);
      expect(historyStore.getState().past).toHaveLength(steps);
      expect(protectActions.redactionCount()).toBe(name === 'redact' ? 1 : 0);
      expect(text(0)).toContain('Page one');
    };
    const dies = await begin(kinds[name]);
    dies.worker.fail();
    expect(await dies.done).toBeNull();
    ended(t('dialogs.error.unexpected'));

    FakePdfiumWorker.hold = () => {
      throw new PdfError('OUT_OF_MEMORY', 'full');
    };
    expect(await kinds[name]()).toBeNull();
    ended(t('dialogs.error.tooLarge'));

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    FakePdfiumWorker.ran = [];
    FakePdfiumWorker.hold = () => {};
    let through = false;
    const late = kinds[name]().finally(() => (through = true));
    while (!FakePdfiumWorker.ran.length) await new Promise((next) => setImmediate(next));
    await vi.advanceTimersByTimeAsync(299_000);
    expect(through).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await late).toBeNull();
    vi.useRealTimers();
    ended(t('dialogs.error.unexpected'));

    FakePdfiumWorker.hold = null;
    expect(await kinds[name]()).toMatchObject({ places: [], pictures: [] });
    expect(text(0)).not.toContain('Page one');
    expect(protectActions.redactionCount()).toBe(0);
  },
);

it.each(['redact', 'redactTexts'] as const)(
  '%s that goes on is not stopped after five minutes, only once it is silent for as long',
  async (name) => {
    if (name === 'redact') await mark();
    for (const silent of [true, false]) {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      let start: (() => void) | undefined;
      FakePdfiumWorker.hold = (next) => (start = next);
      const done = kinds[name]();
      while (!start) await new Promise((next) => setImmediate(next));
      const worker = FakePdfiumWorker.last!;
      for (let page = 0; page < 3; page++) {
        await vi.advanceTimersByTimeAsync(299_000);
        expect(worker.stopped).toBe(false);
        worker.goesOn();
      }
      if (silent) await vi.advanceTimersByTimeAsync(301_000);
      expect(worker.stopped).toBe(silent);
      // the wait for the next paint after it needs them
      vi.useRealTimers();
      start();
      if (silent) expect(await done).toBeNull();
      else expect(await done).not.toBeNull();
    }
    expect(text(0)).not.toContain('Page one');
  },
);

it('a redaction tells of each page that it goes on', async () => {
  const bytes = bytesNow();
  const rect = { left: 0, bottom: 0, right: 500, top: 800 };
  const areas = [0, 1].map((index) => ({ index, rect }));
  const targets = [phrase(1, 'Page one'), phrase(2, 'two')];
  for (const [name, args, least] of [
    ['redact', [false, areas], 4],
    ['redact', [true, areas], 2],
    ['redactTexts', [targets], 8],
  ] as const) {
    const progress = vi.fn();
    await operate({ name, args: [...args], bytes, password: undefined }, progress);
    expect(progress.mock.calls.length, name).toBe(least);
  }
});

it.each(['redact', 'redactTexts'] as const)(
  'Cancel ends %s at once and changes nothing',
  async (name) => {
    if (name === 'redact') await mark();
    const bytes = bytesNow();
    const { done, worker } = await begin(kinds[name]);
    uiStore.getState().busyCancel!();
    expect(await done).toBeNull();
    expect(worker.stopped).toBe(true);
    expect(uiStore.getState()).toMatchObject({ busy: null, busyCancel: null, errorDialog: null });
    expect(bytesNow()).toBe(bytes);
    expect(await kinds[name]()).not.toBeNull();
    expect(text(0)).not.toContain('Page one');
  },
);

it.each(['redact', 'redactTexts'] as const)(
  '%s is done on the page when the worker cannot load its code, as offline',
  async (name) => {
    if (name === 'redact') await mark();
    FakePdfiumWorker.hold = () => {
      throw new Error('Failed to fetch dynamically imported module: /assets/operations-a.js');
    };
    expect(await kinds[name]()).toMatchObject({ places: [], pictures: [] });
    expect(uiStore.getState().errorDialog).toBeNull();
    expect(text(0)).not.toContain('Page one');
  },
);

it('the assistant is told that the user cancelled its redaction', async () => {
  const guard = { assertCurrent() {}, run: 'ai' };
  const { done } = await begin(() => executePdfRedaction([phrase(1, 'Page one')], guard));
  uiStore.getState().busyCancel!();
  await expect(done).rejects.toMatchObject({
    code: 'forbidden',
    message: 'The user cancelled this redaction: do not repeat it.',
  });
  expect(text(0)).toContain('Page one');
});

it("the assistant's redaction in the worker has the bytes of the page, words its refusals and ends with its Stop", async () => {
  const bytes = bytesNow();
  const targets = [phrase(1, 'Page one'), phrase(2, 'two')];
  const onPage = await operate({
    name: 'redactTexts',
    args: [targets],
    bytes,
    password: undefined,
  });
  const guard = { assertCurrent() {} };
  await expect(executePdfRedaction([phrase(1, 'absent')], guard)).rejects.toMatchObject({
    code: 'unsupported',
    message: '"absent" is not in the text of page 1',
  });
  const stop = new AbortController();
  const assertCurrent = () => {
    if (stop.signal.aborted) throw new PdfAgentFailure('stale', 'The run was stopped.');
  };
  const { done, worker } = await begin(() =>
    executePdfRedaction(targets, { assertCurrent, signal: stop.signal }),
  );
  stop.abort();
  await expect(done).rejects.toMatchObject({ code: 'stale' });
  expect(worker.stopped).toBe(true);
  expect(bytesNow()).toBe(bytes);
  expect(await executePdfRedaction(targets, guard)).toMatchObject({ pictures: [] });
  expect(FakePdfiumWorker.ran).toEqual(['redactTexts', 'redactTexts', 'redactTexts']);
  expect(sameId(bytesNow()) === sameId(onPage.bytes)).toBe(true);
});

it('a JPEG is made where there is no document, as in the worker', async () => {
  const convertToBlob = vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(3) }));
  vi.stubGlobal('document', undefined);
  vi.stubGlobal('ImageData', class {});
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext = () => ({ putImageData() {} });
      convertToBlob = convertToBlob;
    },
  );
  const jpeg = await encodeJpegInBrowser(new Uint8Array(4), 1, 1, 85);
  vi.stubGlobal('document', window.document);
  expect(jpeg).toHaveLength(3);
  expect(convertToBlob).toHaveBeenCalledWith({ type: 'image/jpeg', quality: 0.85 });
});
