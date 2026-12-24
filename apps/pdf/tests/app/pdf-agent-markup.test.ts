// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { createPdfAgentSurface, pdfSelection, type PdfAgentSurface } from '@/app/ai/agent-surface';
import { annotationActions } from '@/app/annotations/annotationActions';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { ANNOT, readAnnotations } from '@/engine/pdfium/annots';
import { PdfDocument } from '@/engine/pdfium/document';
import { encryptDocument, PERMISSION } from '@/engine/pdfium/security';
import { readLinks } from '@/engine/pdfium/links';
import { searchPage } from '@/engine/pdfium/textsel';
import { call, openAgent, saved, send, textPdf, toolNames } from './helpers/agent-ops';

let agent: PdfAgentSurface | undefined;
afterEach(() => {
  agent?.dispose();
  agent = undefined;
  documentStore.getState().close();
  vi.restoreAllMocks();
});
const annotations = (page = 0) => readAnnotations(documentStore.getState().doc!, page);

it('PDF agent marks searched text through the annotation command and undoes the run', async () => {
  agent = await openAgent(await textPdf());
  const action = vi.spyOn(annotationActions, 'createMany');
  const [reply] = await send(agent, 'run', [
    call('pdf_markup_add', { pages: [1, 2], query: 'Page', type: 'highlight', color: '#00ff00' }),
  ]);
  expect(reply).toMatchObject({ ok: true, value: { mutated: true } });
  expect(action).toHaveBeenCalledTimes(1);
  expect(historyStore.getState().past.map((entry) => entry.run)).toEqual(['run']);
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
  const before = documentStore.getState().file!.bytes;
  const replies = await send(agent, 'run', [
    call('pdf_markup_add', { pages: [1, 2], query: 'Page', type: 'strikeout', occurrence: 3 }),
    call('pdf_markup_add', { pages: [1], query: 'absent', type: 'underline' }),
    call('pdf_markup_add', { pages: [1], query: 'Page', type: 'circle' }),
    call('pdf_markup_add', { pages: [3], query: 'Page', type: 'underline' }),
    call('pdf_markup_add', { pages: [1], query: 'Page', type: 'underline', color: 'red' }),
    call('pdf_markup_add', { pages: [1], query: 'Page', type: 'underline', extra: 1 }),
  ]);
  expect(replies.map((reply) => !reply.ok && reply.code)).toEqual(Array(6).fill('invalid'));
  expect(documentStore.getState().file!.bytes).toBe(before);
  const [second] = await send(agent, 'second', [
    call('pdf_markup_add', { pages: [1, 2], query: 'Page', type: 'underline', occurrence: 2 }),
  ]);
  expect(second).toMatchObject({ ok: true, value: { mutated: true } });
  expect(annotations(0)).toHaveLength(0);
  expect(annotations(1).map((mark) => mark.subtype)).toEqual([ANNOT.UNDERLINE]);
});

it('PDF agent marks exactly the captured selection', async () => {
  agent = await openAgent(await textPdf());
  const [hit] = searchPage(documentStore.getState().doc!, 0, 'one');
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
  await documentStore.getState().openBytes({ name: 'locked.pdf', bytes }, 'user');
  agent = createPdfAgentSurface();
  const names = await toolNames(agent);
  expect(names).toContain('pdf_text_search');
  expect(names).not.toContain('pdf_markup_add');
  const [refused] = await send(agent, 'run', [
    call('pdf_markup_add', { pages: [1], query: 'Page', type: 'highlight' }),
  ]);
  expect(refused).toMatchObject({ ok: false });
  expect(historyStore.getState().past).toHaveLength(0);
});

/** A rectangle and a text box on page 1, a stamp on page 2; their names. */
async function drawn() {
  const rect = { left: 100, bottom: 300, right: 200, top: 360 };
  await send(agent!, 'draw', [
    call('pdf_shape_add', { page: 1, shape: 'rectangle', rect, color: '#000000', width: 1 }),
    call('pdf_textbox_add', { page: 1, rect, text: 'Reviewed', fontSize: 12 }),
    call('pdf_stamp_add', { page: 2, rect, text: 'DRAFT' }),
  ]);
  const [square, box] = annotations(0);
  return { square: square!.name, box: box!.name, stamp: annotations(1)[0]!.name };
}

it("PDF agent changes an annotation's colour, width, opacity and font size through the properties command", async () => {
  agent = await openAgent(await textPdf());
  const { square, box } = await drawn();
  const action = vi.spyOn(annotationActions, 'update');
  const replies = await send(agent, 'change', [
    call('pdf_annotation_update', {
      page: 1,
      name: square,
      color: '#ff0000',
      fill: '#00ff00',
      width: 3,
      opacity: 50,
    }),
    call('pdf_annotation_update', { page: 1, name: box, fontSize: 20 }),
  ]);
  expect(replies.map((reply) => reply.ok)).toEqual([true, true]);
  expect(action).toHaveBeenCalledTimes(2);
  const [changed, text] = annotations(0);
  expect(changed).toMatchObject({
    color: { r: 255, g: 0, b: 0 },
    interiorColor: { r: 0, g: 255, b: 0 },
    strokeWidth: 3,
  });
  expect(changed!.opacity).toBeCloseTo(0.5, 1);
  expect(text!.fontSize).toBe(20);
  const [cleared] = await send(agent, 'clear', [
    call('pdf_annotation_update', { page: 1, name: square, clearFill: true }),
  ]);
  expect(cleared).toMatchObject({ ok: true, value: { mutated: true } });
  expect(annotations(0)[0]!.interiorColor).toBeNull();
  expect(historyStore.getState().past.map((entry) => entry.run)).toEqual([
    'draw',
    'draw',
    'draw',
    'change',
    'change',
    'clear',
  ]);
  expect(await agent.undoRun({ runId: 'clear' })).toEqual({ ok: true, value: 'undone' });
  expect(await agent.undoRun({ runId: 'change' })).toEqual({ ok: true, value: 'undone' });
  expect(annotations(0)[0]!.color).toEqual({ r: 0, g: 0, b: 0 });
});

it('PDF agent draws polygons, polylines and callouts through the annotation command', async () => {
  agent = await openAgent(await textPdf());
  const action = vi.spyOn(annotationActions, 'createMany');
  const points = [
    { x: 100, y: 100 },
    { x: 200, y: 100 },
    { x: 150, y: 180 },
  ];
  const replies = await send(agent, 'draw', [
    call('pdf_shape_add', { page: 1, shape: 'polygon', points }),
    call('pdf_shape_add', { page: 1, shape: 'polyline', points }),
    call('pdf_textbox_add', {
      page: 1,
      rect: { left: 300, bottom: 500, right: 450, top: 540 },
      text: 'Look here',
      pointTo: { x: 250, y: 450 },
    }),
    call('pdf_shape_add', { page: 1, shape: 'polygon', start: points[0], end: points[1] }),
  ]);
  expect(replies.map((reply) => reply.ok)).toEqual([true, true, true, false]);
  expect(action).toHaveBeenCalledTimes(3);
  expect(annotations(0).map((note) => note.subtype)).toEqual([
    ANNOT.POLYGON,
    ANNOT.POLYLINE,
    ANNOT.FREETEXT,
  ]);
  expect(annotations(0)[0]!.vertices).toHaveLength(3);
});

it("PDF agent changes a callout's stroke colour through the annotation command", async () => {
  agent = await openAgent(await textPdf());
  await send(agent, 'draw', [
    call('pdf_textbox_add', {
      page: 1,
      rect: { left: 300, bottom: 500, right: 450, top: 540 },
      text: 'Look here',
      pointTo: { x: 250, y: 450 },
    }),
  ]);
  const callout = annotations(0)[0]!;
  expect(callout.callout).toBe(true);
  const [reply] = await send(agent, 'change', [
    call('pdf_annotation_update', { page: 1, name: callout.name, color: '#ff0000' }),
  ]);
  expect(reply!.ok).toBe(true);
  expect(annotations(0)[0]!.color).toEqual({ r: 255, g: 0, b: 0 });
});

it('PDF agent moves, resizes and retypes an annotation through the annotation command', async () => {
  agent = await openAgent(await textPdf());
  const { square, box, stamp } = await drawn();
  const action = vi.spyOn(annotationActions, 'update');
  const replies = await send(agent, 'move', [
    call('pdf_annotation_update', {
      page: 1,
      name: box,
      contents: 'Approved',
      translate: { dx: 20, dy: -10 },
    }),
    call('pdf_annotation_update', {
      page: 1,
      name: square,
      rect: { left: 50, bottom: 50, right: 150, top: 90 },
    }),
    call('pdf_annotation_update', { page: 2, name: stamp, translate: { dx: 5, dy: 5 } }),
  ]);
  expect(replies.map((reply) => reply.ok)).toEqual([true, true, true]);
  expect(action).toHaveBeenCalledTimes(3);
  const [resized, text] = annotations(0);
  expect(text).toMatchObject({ contents: 'Approved' });
  expect(text!.rect.left).toBeCloseTo(120, 0);
  expect(text!.rect.top).toBeCloseTo(350, 0);
  expect(resized!.rect).toMatchObject({ left: 50, bottom: 50, right: 150, top: 90 });
  expect(annotations(1)[0]!.rect.left).toBeCloseTo(105, 0);
  expect(await agent.undoRun({ runId: 'move' })).toEqual({ ok: true, value: 'undone' });
  expect(annotations(0)[1]).toMatchObject({ contents: 'Reviewed' });
});

it('PDF agent keeps the text of an annotation whose contents are locked, and may move it', async () => {
  agent = await openAgent(await textPdf());
  await annotationActions.create(0, {
    subtype: ANNOT.FREETEXT,
    rect: { left: 100, bottom: 300, right: 200, top: 340 },
    fontSize: 12,
    contents: 'Signed off',
    flags: 4 | 512,
  });
  const { name } = annotations(0)[0]!;
  const replies = await send(agent, 'locked', [
    call('pdf_annotation_update', { page: 1, name, contents: 'Changed' }),
    call('pdf_annotation_update', { page: 1, name, translate: { dx: 20, dy: 0 } }),
  ]);
  expect(replies.map((reply) => reply.ok || reply.code)).toEqual(['invalid', true]);
  expect(annotations(0)[0]).toMatchObject({ contents: 'Signed off' });
  expect(annotations(0)[0]!.rect.left).toBeCloseTo(120, 0);
});

it("PDF agent refuses annotation properties the annotation's kind does not have", async () => {
  agent = await openAgent(await textPdf());
  const { square, box, stamp } = await drawn();
  const before = documentStore.getState().file!.bytes;
  const replies = await send(agent, 'refused', [
    call('pdf_annotation_update', { page: 1, name: square, fontSize: 14 }),
    // a text box without a callout line draws its border in the text colour
    call('pdf_annotation_update', { page: 1, name: box, color: '#ff0000' }),
    call('pdf_annotation_update', { page: 2, name: stamp, color: '#ff0000' }),
    call('pdf_annotation_update', { page: 2, name: stamp, width: 2 }),
    call('pdf_annotation_update', { page: 1, name: square, fill: '#ff0000', clearFill: true }),
    call('pdf_annotation_update', { page: 1, name: square }),
    call('pdf_annotation_update', { page: 1, name: square, opacity: 2 }),
    call('pdf_annotation_update', { page: 1, name: 'missing', opacity: 50 }),
    call('pdf_annotation_update', {
      page: 1,
      name: square,
      translate: { dx: 1, dy: 1 },
      rect: { left: 0, bottom: 0, right: 10, top: 10 },
    }),
  ]);
  expect(replies.map((reply) => !reply.ok && reply.code)).toEqual(Array(9).fill('invalid'));
  expect(documentStore.getState().file!.bytes).toBe(before);
});

it('PDF agent adds web and page links through the link command', async () => {
  agent = await openAgent(await textPdf());
  const rect = { left: 40, bottom: 600, right: 140, top: 620 };
  const replies = await send(agent, 'links', [
    call('pdf_link_add', { page: 1, rect, url: 'https://example.com/a' }),
    call('pdf_link_add', { page: 1, rect, targetPage: 2 }),
    call('pdf_link_add', { page: 1, rect, url: 'javascript:alert(1)' }),
    call('pdf_link_add', { page: 1, rect }),
    call('pdf_link_add', { page: 1, rect, url: 'https://example.com', targetPage: 2 }),
    call('pdf_link_add', { page: 1, rect, targetPage: 3 }),
  ]);
  expect(replies.map((reply) => reply.ok || reply.code)).toEqual([
    true,
    true,
    'invalid',
    'invalid',
    'invalid',
    'invalid',
  ]);
  const links = await saved((doc) => readLinks(doc, 0));
  expect(links.map((link) => link.uri ?? link.pageIndex)).toEqual(['https://example.com/a', 1]);
  expect(links[0]!.rect.left).toBeCloseTo(40, 0);
  expect(historyStore.getState().past.map((entry) => entry.run)).toEqual(['links', 'links']);
  expect(await agent.undoRun({ runId: 'links' })).toEqual({ ok: true, value: 'undone' });
  expect(await saved((doc) => readLinks(doc, 0))).toEqual([]);
});
