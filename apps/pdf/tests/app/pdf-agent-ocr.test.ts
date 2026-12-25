// SPDX-License-Identifier: Apache-2.0
// pdf_ocr: the Convert > OCR action as an AI tool that reports each page (docs/spec/pdf-agent.md).
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { addDisplayedText } from '../engine/helpers/page-tools';
import type { PdfAgentSurface } from '@/app/ai/agent-surface';
import { convertActions, ocrDoneToast } from '@/app/convert/convertActions';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { createBlankDocument } from '@/engine/pdfium/create';
import { extractPageText } from '@/engine/pdfium/text';
import type { OcrOptions } from '@/engine/ocr';
import type { PdfDocument } from '@/engine/pdfium/document';
import { call, openAgent, saved, textPdf } from './helpers/agent-ops';

const ocr = vi.hoisted(() => ({ pageStarted: undefined as undefined | ((page: number) => void) }));
// Tesseract is too slow for a unit test: each page "recognizes" a known line, with the
// engine's own page loop, skipping and progress reports.
vi.mock('@/engine/ocr', async (load) => {
  const engine = await load<typeof import('@/engine/ocr')>();
  return {
    ...engine,
    async ocrPages(doc: PdfDocument, pages: number[], opts: OcrOptions = {}) {
      const result = { pagesProcessed: 0, pagesSkipped: 0, pagesFailed: 0, words: 0 };
      const todo = pages.filter((page) => {
        const skip = (opts.skipPagesWithText ?? true) && engine.pageHasText(doc, page);
        if (skip) result.pagesSkipped++;
        return !skip;
      });
      for (const [done, page] of todo.entries()) {
        opts.beforePage?.();
        ocr.pageStarted?.(page);
        for (const progress of [0, 0.5, 1])
          opts.onProgress?.({ page, done, total: todo.length, status: 'recognizing', progress });
        await new Promise((resolve) => setTimeout(resolve, 1));
        addDisplayedText(doc, page, `Scanned page ${page + 1}`, 40, 100);
        result.pagesProcessed++;
        result.words += 3;
        opts.onProgress?.({
          page,
          done: done + 1,
          total: todo.length,
          status: 'page done',
          progress: 1,
        });
      }
      return result;
    },
  };
});
vi.mock('@gladoffice/ocr/browser-assets', () => ({ browserOcrAssets: () => ({}) }));

let agent: PdfAgentSurface | undefined;
afterEach(() => {
  agent?.dispose();
  agent = undefined;
  ocr.pageStarted = undefined;
  documentStore.getState().close();
  vi.restoreAllMocks();
});
const scanned = () => createBlankDocument(3, { width: 300, height: 400 });
const pageText = (page: number) => (doc: PdfDocument) => extractPageText(doc, page);

it('PDF agent recognizes scanned pages, reports each page and undoes them with the run', async () => {
  agent = await openAgent(await scanned());
  const action = vi.spyOn(convertActions, 'ocr');
  await agent.inspect({});
  expect(await agent.beginRun({ runId: 'run', attachmentIds: [] })).toEqual({
    ok: true,
    value: null,
  });
  const progress: unknown[] = [];
  const reply = await agent.execute(
    { runId: 'run', call: call('pdf_ocr', { pages: [1, 3] }) },
    { onProgress: (report) => progress.push(report) },
  );
  await agent.endRun({ runId: 'run' });
  expect(reply).toMatchObject({
    ok: true,
    value: {
      mutated: true,
      output: 'Recognized 6 words on 2 page(s); skipped 0 page(s) that already had text.',
    },
  });
  // one report per page, never per recognition percent
  expect(progress).toEqual([
    { done: 0, total: 2 },
    { done: 1, total: 2 },
    { done: 2, total: 2 },
  ]);
  expect(action).toHaveBeenCalledWith(
    expect.objectContaining({ pages: [0, 2], langs: ['eng'], skipPagesWithText: true }),
  );
  expect(await saved(pageText(0))).toContain('Scanned page 1');
  expect((await saved(pageText(1))).trim()).toBe('');
  expect(await saved(pageText(2))).toContain('Scanned page 3');
  expect(historyStore.getState().past.at(-1)).toMatchObject({
    label: 'ocr: page 1, 3',
    run: 'run',
  });
  expect(await agent.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
  expect((await saved(pageText(0))).trim()).toBe('');
});

it('PDF agent OCR leaves pages with text alone and checks its languages', async () => {
  agent = await openAgent(
    await textPdf([
      [0, 'A text layer'],
      [1, 'A text layer'],
    ]),
  );
  const past = historyStore.getState().past.length;
  await agent.inspect({});
  await agent.beginRun({ runId: 'run', attachmentIds: [] });
  const skipped = await agent.execute({ runId: 'run', call: call('pdf_ocr') });
  const unknown = await agent.execute({
    runId: 'run',
    call: call('pdf_ocr', { languages: ['klingon'] }),
  });
  await agent.endRun({ runId: 'run' });
  expect(skipped).toMatchObject({
    ok: true,
    value: { output: 'Nothing changed: the 2 listed page(s) already have text.' },
  });
  expect(skipped.ok && skipped.value.mutated).toBeFalsy();
  expect(historyStore.getState().past).toHaveLength(past);
  expect(unknown).toMatchObject({ ok: false, code: 'invalid' });
});

it('PDF agent OCR stops between pages when the run is stopped', async () => {
  agent = await openAgent(await scanned());
  const before = documentStore.getState().file!.bytes;
  await agent.inspect({});
  await agent.beginRun({ runId: 'run', attachmentIds: [] });
  let stopping: Promise<unknown> | undefined;
  ocr.pageStarted = (page) => {
    if (page === 1) stopping = agent!.endRun({ runId: 'run' });
  };
  const reply = await agent.execute({ runId: 'run', call: call('pdf_ocr') });
  await stopping;
  expect(reply).toMatchObject({ ok: false, code: 'stale' });
  expect(documentStore.getState().file!.bytes).toBe(before);
  expect(await saved((doc) => extractPageText(doc, 0).trim())).toBe('');
});

it('the OCR dialog names the pages that could not be read', () => {
  const read = { pagesProcessed: 3, pagesSkipped: 1, pagesFailed: 0, words: 40 };
  expect(ocrDoneToast(read)).toEqual({
    text: 'OCR finished: 3 page(s) processed, 1 skipped, 40 words.',
    kind: 'success',
  });
  expect(ocrDoneToast({ ...read, pagesFailed: 2 })).toEqual({
    text: 'OCR finished: 3 page(s) processed, 1 skipped, 40 words. 2 page(s) could not be read and have no text.',
    kind: 'info',
  });
});
