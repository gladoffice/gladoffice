// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { createPdfAgentSurface, pdfSelection, type PdfAgentSurface } from '@/app/ai/agent-surface';
import { annotationActions } from '@/app/annotations/annotationActions';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { ANNOT, readAnnotations } from '@/engine/pdfium/annots';
import { PdfDocument } from '@/engine/pdfium/document';
import { encryptDocument, PERMISSION } from '@/engine/pdfium/security';
import { searchPage } from '@/engine/pdfium/textsel';
import { call, openAgent, saved, send, textPdf, toolNames } from './helpers/agent-ops';

let agent: PdfAgentSurface | undefined;
afterEach(() => {
  agent?.dispose();
  agent = undefined;
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});
const annotations = (page = 0) => readAnnotations(useDocumentStore.getState().doc!, page);

it('PDF agent marks searched text through the annotation command and undoes the run', async () => {
  agent = await openAgent(await textPdf());
  const action = vi.spyOn(annotationActions, 'createMany');
  const [reply] = await send(agent, 'run', [
    call('pdf_markup_add', { pages: [1, 2], query: 'Page', type: 'highlight', color: '#00ff00' }),
  ]);
  expect(reply).toMatchObject({ ok: true, value: { mutated: true } });
  expect(action).toHaveBeenCalledTimes(1);
  expect(useHistoryStore.getState().past.map((entry) => entry.run)).toEqual(['run']);
  const marks = await saved((doc) => [0, 1].flatMap((page) => readAnnotations(doc, page)));
  expect(marks.map((mark) => mark.subtype)).toEqual([ANNOT.HIGHLIGHT, ANNOT.HIGHLIGHT]);
  expect(marks[0]!.color).toEqual({ r: 0, g: 255, b: 0 });
  expect(marks[0]!.quads?.length).toBeGreaterThan(0);
  expect(await agent.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
  expect(annotations(0)).toHaveLength(0);
  expect(annotations(1)).toHaveLength(0);
});

it('PDF agent markup picks one occurrence and refuses missing or invalid targets', async () => {
  agent = await openAgent(await textPdf());
  const before = useDocumentStore.getState().file!.bytes;
  const replies = await send(agent, 'run', [
    call('pdf_markup_add', { pages: [1, 2], query: 'Page', type: 'strikeout', occurrence: 3 }),
    call('pdf_markup_add', { pages: [1], query: 'absent', type: 'underline' }),
    call('pdf_markup_add', { pages: [1], query: 'Page', type: 'circle' }),
    call('pdf_markup_add', { pages: [3], query: 'Page', type: 'underline' }),
    call('pdf_markup_add', { pages: [1], query: 'Page', type: 'underline', color: 'red' }),
    call('pdf_markup_add', { pages: [1], query: 'Page', type: 'underline', extra: 1 }),
  ]);
  expect(replies.map((reply) => !reply.ok && reply.code)).toEqual(Array(6).fill('invalid'));
  expect(useDocumentStore.getState().file!.bytes).toBe(before);
  const [second] = await send(agent, 'second', [
    call('pdf_markup_add', { pages: [1, 2], query: 'Page', type: 'underline', occurrence: 2 }),
  ]);
  expect(second).toMatchObject({ ok: true, value: { mutated: true } });
  expect(annotations(0)).toHaveLength(0);
  expect(annotations(1).map((mark) => mark.subtype)).toEqual([ANNOT.UNDERLINE]);
});

it('PDF agent marks exactly the captured selection', async () => {
  agent = await openAgent(await textPdf());
  const [hit] = searchPage(useDocumentStore.getState().doc!, 0, 'one');
  const selectionId = agent.captureSelection(
    pdfSelection('one', [1], { start: hit!.start, count: hit!.count }),
  )!;
  expect(await toolNames(agent, selectionId)).toContain('pdf_markup_selection');
  const plain = agent.captureSelection(pdfSelection('one', [1]))!;
  expect(await toolNames(agent, plain)).not.toContain('pdf_markup_selection');
  const [marked, again] = await send(
    agent,
    'selection',
    [
      call('pdf_markup_selection', { type: 'squiggly', note: 'Check this' }),
      call('pdf_markup_selection', { type: 'highlight' }),
    ],
    { selectionId },
  );
  expect(marked).toMatchObject({ ok: true, value: { mutated: true } });
  expect(again).toMatchObject({ ok: true, value: { mutated: true } });
  const [squiggly] = annotations(0);
  expect(squiggly).toMatchObject({ subtype: ANNOT.SQUIGGLY, contents: 'Check this' });
  expect(squiggly!.quads).toEqual(hit!.rects);
  expect(await agent.undoRun({ runId: 'selection' })).toEqual({ ok: true, value: 'undone' });
  expect(annotations(0)).toHaveLength(0);
});

it('PDF agent draws shapes, text boxes and stamps and removes a named annotation', async () => {
  agent = await openAgent(await textPdf());
  const rect = { left: 100, bottom: 300, right: 200, top: 360 };
  const replies = await send(agent, 'run', [
    call('pdf_shape_add', { page: 1, shape: 'rectangle', rect, fill: '#0000ff' }),
    call('pdf_shape_add', {
      page: 1,
      shape: 'arrow',
      start: { x: 10, y: 10 },
      end: { x: 90, y: 90 },
    }),
    call('pdf_shape_add', {
      page: 1,
      shape: 'ellipse',
      start: { x: 1, y: 1 },
      end: { x: 9, y: 9 },
    }),
    call('pdf_textbox_add', { page: 2, rect, text: 'Reviewed', fontSize: 14 }),
    call('pdf_stamp_add', { page: 2, rect, text: 'APPROVED' }),
  ]);
  expect(replies.map((reply) => reply.ok)).toEqual([true, true, false, true, true]);
  expect(annotations(0).map((item) => item.subtype)).toEqual([ANNOT.SQUARE, ANNOT.LINE]);
  expect(annotations(0)[0]!.interiorColor).toEqual({ r: 0, g: 0, b: 255 });
  const second = annotations(1);
  expect(second.map((item) => item.subtype)).toEqual([ANNOT.FREETEXT, ANNOT.STAMP]);
  expect(second[0]!.contents).toBe('Reviewed');
  const [removed, missing] = await send(agent, 'remove', [
    call('pdf_annotation_remove', { page: 2, name: second[1]!.name }),
    call('pdf_annotation_remove', { page: 2, name: 'no-such-name' }),
  ]);
  expect(removed).toMatchObject({ ok: true, value: { mutated: true } });
  expect(missing).toMatchObject({ ok: false, code: 'invalid' });
  expect(annotations(1).map((item) => item.subtype)).toEqual([ANNOT.FREETEXT]);
  expect(await agent.undoRun({ runId: 'remove' })).toEqual({ ok: true, value: 'undone' });
  expect(annotations(1)).toHaveLength(2);
  expect(await agent.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
  expect(annotations(0)).toHaveLength(0);
  expect(annotations(1)).toHaveLength(0);
});

it('PDF agent offers markup only when the PDF permits annotating', async () => {
  const source = await PdfDocument.open(await textPdf());
  encryptDocument(source, {
    userPassword: 'user',
    ownerPassword: 'owner',
    permissions: PERMISSION.COPY,
  });
  const bytes = source.save();
  source.dispose();
  await useDocumentStore.getState().openBytes({ name: 'locked.pdf', bytes }, 'user');
  agent = createPdfAgentSurface();
  const names = await toolNames(agent);
  expect(names).toContain('pdf_text_search');
  expect(names).not.toContain('pdf_markup_add');
  const [refused] = await send(agent, 'run', [
    call('pdf_markup_add', { pages: [1], query: 'Page', type: 'highlight' }),
  ]);
  expect(refused).toMatchObject({ ok: false });
  expect(useHistoryStore.getState().past).toHaveLength(0);
});
