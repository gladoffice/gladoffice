// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import type { PdfAgentSurface } from '@/app/ai/agent-surface';
import { decorationActions } from '@/app/document/decoration-actions';
import { useDocumentStore } from '@/app/stores/documentStore';
import { extractPageText } from '@/engine/pdfium/text';
import { call, openAgent, saved, send, textPdf } from './helpers/agent-ops';

let agent: PdfAgentSurface | undefined;
afterEach(() => {
  agent?.dispose();
  agent = undefined;
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});
const pageTexts = () => saved((doc) => [0, 1].map((page) => extractPageText(doc, page)));

it('PDF agent adds page numbers and Bates numbers through the decoration commands', async () => {
  agent = await openAgent(await textPdf());
  const numbers = vi.spyOn(decorationActions, 'pageNumbers');
  const bates = vi.spyOn(decorationActions, 'bates');
  const [numbered, noToken] = await send(agent, 'numbers', [
    call('pdf_page_numbers_add', {
      pages: [1, 2],
      position: 'bottom-center',
      format: 'Page {page} of {total}',
    }),
    call('pdf_page_numbers_add', { pages: [1], position: 'top-left', format: 'No number' }),
  ]);
  expect(numbered).toMatchObject({ ok: true, value: { mutated: true } });
  expect(noToken).toMatchObject({ ok: false, code: 'invalid' });
  expect(numbers).toHaveBeenCalledTimes(1);
  const [first, second] = await pageTexts();
  expect(first).toContain('Page 1 of 2');
  expect(second).toContain('Page 2 of 2');
  expect(await agent.undoRun({ runId: 'numbers' })).toEqual({ ok: true, value: 'undone' });
  expect((await pageTexts())[0]).not.toContain('Page 1 of 2');

  const [stamped, overflow] = await send(agent, 'bates', [
    call('pdf_bates_add', { pages: [2, 1], prefix: 'ACME-', start: 7, digits: 4 }),
    call('pdf_bates_add', { pages: [1, 2], prefix: 'A\nB' }),
  ]);
  expect(stamped).toMatchObject({ ok: true, value: { mutated: true } });
  expect(overflow).toMatchObject({ ok: false, code: 'invalid' });
  expect(bates).toHaveBeenCalledTimes(1);
  const [one, two] = await pageTexts();
  expect(two).toContain('ACME-0007');
  expect(one).toContain('ACME-0008');
  expect(await agent.undoRun({ runId: 'bates' })).toEqual({ ok: true, value: 'undone' });
  expect((await pageTexts())[1]).not.toContain('ACME-0007');
});

it('PDF agent adds a background colour beneath the page content', async () => {
  agent = await openAgent(await textPdf());
  const background = vi.spyOn(decorationActions, 'background');
  const [painted, nothing, noReader] = await send(agent, 'run', [
    call('pdf_background_add', { pages: [1], color: '#fff7e0', opacity: 0.5 }),
    call('pdf_background_add', { pages: [1] }),
    call('pdf_background_add', { pages: [1], attachment: 0 }),
  ]);
  expect(painted).toMatchObject({ ok: true, value: { mutated: true } });
  expect(nothing).toMatchObject({ ok: false, code: 'invalid' });
  expect(noReader).toMatchObject({ ok: false });
  expect(background).toHaveBeenCalledTimes(1);
  expect(background.mock.calls[0]![0]).toMatchObject({
    pages: [0],
    color: { r: 255, g: 247, b: 224, a: 255 },
    opacity: 0.5,
  });
  expect((await pageTexts())[0]).toContain('Page one');
  expect(await agent.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
});
