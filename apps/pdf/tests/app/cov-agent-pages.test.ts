// SPDX-License-Identifier: Apache-2.0
// The PDF agent's page tools change the real document and undo with the run
// (docs/spec/pdf-agent.md, page tools).
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import type { OfficeFile } from '@gladoffice/platform';
import { firstCharacterBox, numberedPages } from '../engine/helpers/page-tools';
import type { PdfAgentSurface } from '@/app/ai/agent-surface';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { call, openAgent, saved, send } from './helpers/agent-ops';

let agent: PdfAgentSurface | undefined;
afterEach(() => {
  agent?.dispose();
  agent = undefined;
  documentStore.getState().close();
  vi.restoreAllMocks();
});

/** The label of each saved page ("P01", …, or "" for a blank page). */
const labels = () =>
  saved((doc) =>
    Array.from({ length: doc.pageCount }, (_, page) => extractPageText(doc, page).trim()),
  );
/** The displayed size of each page in the store and in the saved bytes. */
const sizes = async () => {
  const store = documentStore.getState().pages.map((page) => [page.width, page.height]);
  const bytes = await saved((doc) =>
    doc.allPageInfos().map((info) => [Math.round(info.width), Math.round(info.height)]),
  );
  expect(store.map(([w, h]) => [Math.round(w!), Math.round(h!)])).toEqual(bytes);
  return bytes;
};

it('PDF agent pdf_pages_insert_blank adds blank pages of the asked size and undo removes them', async () => {
  agent = await openAgent(await numberedPages(3));
  const [reply] = await send(agent, 'insert', [
    call('pdf_pages_insert_blank', {
      beforePage: 2,
      count: 2,
      paper: { width: 300, height: 500 },
    }),
  ]);
  expect(reply).toMatchObject({ ok: true, value: { mutated: true } });
  expect(await labels()).toEqual(['P01', '', '', 'P02', 'P03']);
  expect(await sizes()).toEqual([
    [200, 400],
    [300, 500],
    [300, 500],
    [200, 400],
    [200, 400],
  ]);
  expect(historyStore.getState().past.map((entry) => entry.run)).toEqual(['insert']);
  expect(await agent.undoRun({ runId: 'insert' })).toEqual({ ok: true, value: 'undone' });
  expect(await labels()).toEqual(['P01', 'P02', 'P03']);
  expect(documentStore.getState().pages).toHaveLength(3);
});

it('PDF agent pdf_pages_duplicate copies pages after the last one and undo removes the copies', async () => {
  agent = await openAgent(await numberedPages(3));
  const [reply] = await send(agent, 'duplicate', [call('pdf_pages_duplicate', { pages: [3, 1] })]);
  expect(reply).toMatchObject({ ok: true, value: { mutated: true } });
  expect(await labels()).toEqual(['P01', 'P02', 'P03', 'P01', 'P03']);
  expect(documentStore.getState().pages).toHaveLength(5);
  expect(await agent.undoRun({ runId: 'duplicate' })).toEqual({ ok: true, value: 'undone' });
  expect(await labels()).toEqual(['P01', 'P02', 'P03']);
});

it('PDF agent pdf_pages_reorder puts pages in the given order and undo restores it', async () => {
  agent = await openAgent(await numberedPages(4));
  const [reply] = await send(agent, 'reorder', [
    call('pdf_pages_reorder', { order: [3, 1, 4, 2] }),
  ]);
  expect(reply).toMatchObject({ ok: true, value: { mutated: true } });
  expect(await labels()).toEqual(['P03', 'P01', 'P04', 'P02']);
  expect(await agent.undoRun({ runId: 'reorder' })).toEqual({ ok: true, value: 'undone' });
  expect(await labels()).toEqual(['P01', 'P02', 'P03', 'P04']);
});

it('PDF agent pdf_pages_resize scales every page to the paper and undo restores the sizes', async () => {
  agent = await openAgent(await numberedPages(2));
  const [reply] = await send(agent, 'resize', [
    call('pdf_pages_resize', { paper: { width: 400, height: 800 } }),
  ]);
  expect(reply).toMatchObject({ ok: true, value: { mutated: true } });
  expect(await sizes()).toEqual([
    [400, 800],
    [400, 800],
  ]);
  // the content is scaled with the page: the label stays centred, twice as far in
  const box = await saved((doc) => firstCharacterBox(doc, 0, 'P01'));
  expect(box.left).toBeGreaterThan(150);
  expect(box.bottom).toBeGreaterThan(350);
  expect(await labels()).toEqual(['P01', 'P02']);
  expect(await agent.undoRun({ runId: 'resize' })).toEqual({ ok: true, value: 'undone' });
  expect(await sizes()).toEqual([
    [200, 400],
    [200, 400],
  ]);
});

it('PDF agent pdf_pages_delete removes exactly the named pages and undo brings them back', async () => {
  agent = await openAgent(await numberedPages(4));
  const [reply] = await send(agent, 'delete', [call('pdf_pages_delete', { pages: [3, 1] })]);
  expect(reply).toMatchObject({
    ok: true,
    value: { mutated: true, summary: 'Deleted pages 1, 3' },
  });
  expect(await labels()).toEqual(['P02', 'P04']);
  expect(documentStore.getState().pages).toHaveLength(2);
  expect(await agent.undoRun({ runId: 'delete' })).toEqual({ ok: true, value: 'undone' });
  expect(await labels()).toEqual(['P01', 'P02', 'P03', 'P04']);
});

it('PDF agent pdf_pages_list returns the size and rotation of the asked pages in order', async () => {
  agent = await openAgent(await numberedPages(3, true));
  const [reply, invalid] = await send(agent, 'list', [
    call('pdf_pages_list', { pages: [3, 1] }),
    call('pdf_pages_list', { pages: [4] }),
  ]);
  expect(reply).toMatchObject({ ok: true });
  const listed = JSON.parse(reply!.ok ? reply!.value.output : '[]') as Record<string, number>[];
  const pages = documentStore.getState().pages;
  // each with its crop box, the space areas are given in (these pages are cropped at 30, 40)
  const box = expect.objectContaining({ left: 30, bottom: 40, top: 420 });
  expect(listed).toEqual([
    { ...pages[2], page: 3, box },
    { ...pages[0], page: 1, box },
  ]);
  // numberedPages(…, mixed) rotates page n by n - 1 quarter turns
  expect(listed.map((page) => page.rotation)).toEqual([2, 0]);
  expect(listed[0]).toMatchObject({ width: expect.any(Number), height: expect.any(Number) });
  expect(invalid).toMatchObject({ ok: false, code: 'invalid' });
  expect(historyStore.getState().past).toHaveLength(0);
});

it('PDF agent pdf_pages_nup output has one sheet per N pages with each page in its cell', async () => {
  const openOutput = vi.fn<(file: OfficeFile) => void>();
  agent = await openAgent(await numberedPages(5), { openOutput });
  const before = documentStore.getState().file!.bytes;
  const [reply] = await send(agent, 'nup', [
    call('pdf_pages_nup', { perSheet: 2, direction: 'horizontal', separator: false }),
  ]);
  expect(reply).toMatchObject({ ok: true });
  expect(openOutput).toHaveBeenCalledTimes(1);
  const file = openOutput.mock.calls[0]![0];
  expect(file.name).toBe('source-nup.pdf');
  const output = await PdfDocument.open(file.bytes);
  try {
    // 5 pages, 2 per sheet: 3 landscape sheets of the turned 200 x 400 page
    expect(output.pageCount).toBe(3);
    for (let sheet = 0; sheet < 3; sheet++)
      expect(output.pageInfo(sheet)).toMatchObject({ width: 400, height: 200 });
    for (let i = 0; i < 5; i++) {
      const box = firstCharacterBox(output, Math.floor(i / 2), `P0${i + 1}`);
      const left = (i % 2) * 200;
      expect(box.left).toBeGreaterThanOrEqual(left);
      expect(box.right).toBeLessThanOrEqual(left + 200);
    }
  } finally {
    output.dispose();
  }
  expect(documentStore.getState().file!.bytes).toBe(before);
});

it('PDF agent pdf_pages_split_grid output has one page per cell with the cell size', async () => {
  const openOutput = vi.fn<(file: OfficeFile) => void>();
  agent = await openAgent(await numberedPages(2), { openOutput });
  const before = documentStore.getState().file!.bytes;
  const [half, quarter] = await send(agent, 'grid', [
    call('pdf_pages_split_grid', { count: 2 }),
    call('pdf_pages_split_grid', { count: 4 }),
  ]);
  expect(half).toMatchObject({ ok: true });
  expect(quarter).toMatchObject({ ok: true });
  expect(openOutput).toHaveBeenCalledTimes(2);
  const read = async (index: number) => {
    const file = openOutput.mock.calls[index]![0];
    expect(file.name).toBe('source-grid.pdf');
    const output = await PdfDocument.open(file.bytes);
    try {
      return output.allPageInfos().map((info) => [info.width, info.height]);
    } finally {
      output.dispose();
    }
  };
  // two 200 x 400 pages: two columns of 100 x 400, then a 2 x 2 grid of 100 x 200
  expect(await read(0)).toEqual(Array.from({ length: 4 }, () => [100, 400]));
  expect(await read(1)).toEqual(Array.from({ length: 8 }, () => [100, 200]));
  expect(documentStore.getState().file!.bytes).toBe(before);
  expect(historyStore.getState().past).toHaveLength(0);
});
