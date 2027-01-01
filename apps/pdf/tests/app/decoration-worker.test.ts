// SPDX-License-Identifier: Apache-2.0
// Decorations in the PDFium worker (docs/spec/editors/pdf.md, Marks on many pages).
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeFixture } from '../engine/helpers/fixtures';
import { FakePdfiumWorker, stubPdfiumWorker } from './helpers/pdfium-worker';
import { decorated, decorationActions } from '@/app/document/decoration-actions';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { uiStore } from '@/app/stores/uiStore';
import { processBatch } from '@/engine/batch';
import { readDecorationGroups } from '@/engine/pdfium/decoration-groups';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';

const style = { font: 'Helvetica', size: 10, color: { r: 0, g: 0, b: 0, a: 255 } } as const;
const pages = [0, 1];
const numbers = { position: 'top-left', format: 'n{page}', start: 1, margin: 20, style } as const;
const mark = { kind: 'text', text: 'DRAFT', opacity: 1, rotation: 0, position: 'center' } as const;
const color = { r: 255, g: 240, b: 200, a: 255 };
const bates = { start: 1, digits: 3, prefix: 'B', suffix: '', margin: 20, style } as const;
const text = (page: number) => extractPageText(documentStore.getState().doc!, page);

beforeEach(async () => {
  stubPdfiumWorker();
  const bytes = await makeFixture('two-pages');
  await documentStore.getState().openBytes({ name: 'small.pdf', bytes });
});
afterEach(() => {
  documentStore.getState().close();
  uiStore.setState({ errorDialog: null });
  vi.unstubAllGlobals();
});

it('every decoration and its removal is made in the worker, in a small file too', async () => {
  expect(await decorationActions.pageNumbers({ ...numbers, pages })).toBe(true);
  expect(await decorationActions.watermark({ ...mark, pages })).toBe(true);
  expect(await decorationActions.bates({ ...bates, position: 'bottom-left', pages })).toBe(true);
  expect(await decorationActions.background({ color, opacity: 1, pages })).toBe(true);
  const footer = { left: 'foot' };
  expect(
    await decorationActions.headerFooter({ header: {}, footer, margin: 40, style, pages }),
  ).toBe(true);
  for (const word of ['n2', 'DRAFT', 'B002', 'foot']) expect(text(1)).toContain(word);
  const groups = readDecorationGroups(documentStore.getState().doc!);
  const { id } = groups.find(({ kind }) => kind === 'watermark')!;
  expect(await decorationActions.remove(id)).toBe(true);
  expect(text(1)).not.toContain('DRAFT');
  expect(FakePdfiumWorker.did).toEqual(Array(6).fill('decorate'));
  expect(historyStore.getState().past).toHaveLength(6);
});

it('a batch has its watermark and Bates numbers made in the worker, and its Cancel ends that', async () => {
  const bytes = documentStore.getState().file!.bytes;
  const stop = new AbortController();
  const { signal } = stop;
  const run = (names: string[]) =>
    processBatch(
      names.map((name) => ({ name, bytes })),
      [
        { kind: 'rotate', turns: 1 },
        { kind: 'watermark', text: 'DRAFT' },
        { kind: 'bates', options: { ...bates, position: 'top-left' } },
      ],
      {
        signal,
        mark: (from, password, edit) =>
          decorated(from, password, edit, () => signal.throwIfAborted(), signal),
      },
    );
  const { files } = await run(['a.pdf', 'b.pdf']);
  const doc = await PdfDocument.open(files['b-processed.pdf']!);
  expect(extractPageText(doc, 1)).toContain('B004');
  expect(extractPageText(doc, 1)).toContain('DRAFT');
  expect(doc.pageInfo(1).rotation).toBe(1);
  doc.dispose();
  expect(FakePdfiumWorker.did).toEqual(Array(4).fill('decorate'));

  const starts: (() => void)[] = [];
  FakePdfiumWorker.hold = (start) => starts.push(start);
  const stopped = run(['a.pdf', 'b.pdf']);
  await vi.waitFor(() => expect(starts).toHaveLength(1));
  stop.abort();
  expect((await stopped).records.map(({ status }) => status)).toEqual(['cancelled', 'cancelled']);
  FakePdfiumWorker.hold = null;
});

it.each([
  ['its dialog', (stop: AbortController) => stop.abort()],
  ["the overlay's Cancel", () => uiStore.getState().busyCancel!()],
])('one that %s stops changes nothing, and the next has a new worker', async (_, end) => {
  const starts: (() => void)[] = [];
  FakePdfiumWorker.hold = (start) => starts.push(start);
  const stop = new AbortController();
  const before = documentStore.getState().file!.bytes;
  const done = decorationActions.watermark({ ...mark, pages }, { signal: stop.signal });
  await vi.waitFor(() => expect(starts).toHaveLength(1));
  end(stop);
  expect(await done).toBe(false);
  expect(documentStore.getState().file!.bytes).toBe(before);
  expect(uiStore.getState().errorDialog).toBe(null);
  FakePdfiumWorker.hold = null;
  expect(await decorationActions.watermark({ ...mark, pages })).toBe(true);
  expect(FakePdfiumWorker.did).toEqual(['decorate']);
});
