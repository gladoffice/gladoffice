// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { pageActions } from '@/app/document/pageActions';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import {
  createRectObject,
  insertObject,
  generateContent,
  objectBounds,
} from '@/engine/pdfium/objects';
import { ANNOT, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import * as geometry from '@/engine/pdfdoc/page-tools-geometry-inverse';
let surface: ReturnType<typeof createPdfAgentSurface>;
afterEach(() => {
  surface?.dispose();
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});
async function setup(permissions = { modify: true, copy: true }) {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'resize.pdf', bytes: await makeFixture('text') });
  surface = createPdfAgentSurface({ sessionId: 'geometry', permissions: () => permissions });
  await surface.setAccess({ generation: 1, available: true });
  const context = await surface.inspect({ requestId: 'inspect', sessionId: 'geometry' });
  if (!context.ok) throw new Error(context.message);
  await surface.beginRun({
    requestId: 'begin',
    sessionId: 'geometry',
    runId: 'run',
    contextId: context.value.contextId,
    expected: context.value.stamp,
    policyRevision: context.value.manifest.policyRevision,
    accessGeneration: 1,
    attachmentIds: [],
  });
  return context.value;
}
async function resize(context: Awaited<ReturnType<typeof setup>>) {
  return surface.execute({
    requestId: 'resize',
    sessionId: 'geometry',
    runId: 'run',
    operationId: 'resize',
    expected: context.stamp,
    call: { id: 'resize', name: 'pdf_pages_resize', input: { paper: { width: 300, height: 300 } } },
  });
}
async function undo() {
  await surface.endRun({
    requestId: 'end',
    sessionId: 'geometry',
    runId: 'run',
    outcome: 'finished',
  });
  const context = await surface.inspect({ requestId: 'after', sessionId: 'geometry' });
  if (!context.ok) throw new Error(context.message);
  return surface.undo({
    requestId: 'undo',
    sessionId: 'geometry',
    target: { runId: 'run' },
    expected: context.value.stamp,
  });
}
it('agent resize selectively restores original geometry while preserving later objects and notes at their exact current coordinates', async () => {
  const context = await setup();
  expect(await resize(context)).toMatchObject({
    ok: true,
    value: { receipts: [expect.objectContaining({ undo: 'selective' })] },
  });
  const rect = { left: 10, bottom: 20, right: 50, top: 70 };
  await runDocumentOp('manual object and note', (doc) => {
    insertObject(
      doc,
      0,
      createRectObject(doc, 10, 20, 40, 50, { fill: { r: 255, g: 0, b: 0, a: 255 } }),
    );
    generateContent(doc, 0);
    createAnnotation(doc, 0, {
      subtype: ANNOT.TEXT,
      rect,
      contents: 'Later note',
      name: 'manual-note',
    });
  });
  const noteRect = readAnnotations(useDocumentStore.getState().doc!, 0)[0]!.rect;
  expect(await undo()).toMatchObject({ ok: true, value: { status: 'undone' } });
  const doc = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  try {
    expect(doc.pageInfo(0)).toMatchObject({ width: 595, height: 842 });
    expect(extractPageText(doc, 0)).toContain('Hello GladOffice PDF');
    expect(objectBounds(doc, doc.m.FPDFPage_GetObject(doc.page(0), 1))).toEqual(rect);
    expect(readAnnotations(doc, 0)).toEqual([
      expect.objectContaining({ contents: 'Later note', rect: noteRect }),
    ]);
  } finally {
    doc.dispose();
  }
});
it('agent resize overlapping later geometry conflicts without changing current bytes or history', async () => {
  const context = await setup();
  await resize(context);
  await pageActions.scaleToPaper({ width: 400, height: 500 });
  const file = useDocumentStore.getState().file,
    history = useHistoryStore.getState().past;
  expect(await undo()).toMatchObject({ ok: true, value: { status: 'conflict' } });
  expect(useDocumentStore.getState().file).toBe(file);
  expect(useHistoryStore.getState().past).toBe(history);
});
it('agent resize staging cannot broaden revoked permissions or acknowledge an unadopted result', async () => {
  const permissions = { modify: true, copy: true };
  const context = await setup(permissions);
  const file = useDocumentStore.getState().file;
  const original = geometry.preparePageGeometryInverse;
  vi.spyOn(geometry, 'preparePageGeometryInverse').mockImplementationOnce(async (...args) => {
    const output = await original(...args);
    permissions.modify = false;
    return output;
  });
  expect(await resize(context)).toMatchObject({ ok: false, code: 'forbidden' });
  expect(useDocumentStore.getState().file).toBe(file);
  expect(useHistoryStore.getState().past).toHaveLength(0);
  expect(
    await surface.queryRun({ requestId: 'query', sessionId: 'geometry', runId: 'run' }),
  ).toMatchObject({ ok: true, value: { receipts: [] } });
});

it('agent resize staging rejects source replacement after native work without a receipt', async () => {
  const context = await setup();
  const original = geometry.preparePageGeometryInverse;
  vi.spyOn(geometry, 'preparePageGeometryInverse').mockImplementationOnce(async (...args) => {
    const output = await original(...args);
    await useDocumentStore
      .getState()
      .openBytes({ name: 'successor.pdf', bytes: await makeFixture('blank') });
    return output;
  });
  expect((await resize(context)).ok).toBe(false);
  expect(useDocumentStore.getState().file?.name).toBe('successor.pdf');
  expect(useDocumentStore.getState().dirty).toBe(false);
  expect(useHistoryStore.getState().past).toHaveLength(0);
  expect(
    await surface.queryRun({ requestId: 'query', sessionId: 'geometry', runId: 'run' }),
  ).toMatchObject({ ok: true, value: { receipts: [] } });
});
