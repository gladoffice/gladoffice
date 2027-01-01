// SPDX-License-Identifier: Apache-2.0
// Decorations in the PDFium worker (docs/spec/editors/pdf.md, Marks on many pages).
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeFixture } from '../engine/helpers/fixtures';
import { FakePdfiumWorker, stubPdfiumWorker } from './helpers/pdfium-worker';
import { decorationActions } from '@/app/document/decoration-actions';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { uiStore } from '@/app/stores/uiStore';
import { readDecorationGroups } from '@/engine/pdfium/decoration-groups';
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
