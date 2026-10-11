// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { createField, FIELD, FIELD_FLAG, readFields } from '@/engine/pdfium/forms';
import { ANNOT, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { formActions } from '@/app/forms/formActions';
import { annotationActions } from '@/app/annotations/annotationActions';
import type { AgentContext } from '@/app/ai/run-contract';

let surface: ReturnType<typeof createPdfAgentSurface> | undefined;
afterEach(() => {
  surface?.dispose();
  surface = undefined;
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});

async function setup() {
  const doc = await PdfDocument.open(await makeFixture('text'));
  createField(doc, 0, {
    type: FIELD.TEXTFIELD,
    name: 'Name',
    value: 'Before',
    rect: { left: 50, bottom: 50, right: 200, top: 80 },
  });
  createField(doc, 0, {
    type: FIELD.TEXTFIELD,
    name: 'Password',
    value: 'hidden-sentinel',
    flags: FIELD_FLAG.PASSWORD,
    rect: { left: 50, bottom: 100, right: 200, top: 130 },
  });
  createAnnotation(doc, 0, {
    subtype: ANNOT.TEXT,
    name: 'original-note',
    contents: 'Original note',
    rect: { left: 300, bottom: 50, right: 320, top: 70 },
  });
  const bytes = doc.save();
  doc.dispose();
  await useDocumentStore.getState().openBytes({ name: 'forms-notes.pdf', bytes });
  surface = createPdfAgentSurface({ sessionId: 'pdf' });
  await surface.setAccess({ generation: 1, available: true });
  const inspected = await surface.inspect({ requestId: 'inspect', sessionId: 'pdf' });
  if (!inspected.ok) throw new Error(inspected.message);
  const context = inspected.value;
  expect(
    await surface.beginRun({
      requestId: 'begin',
      sessionId: 'pdf',
      runId: 'run',
      contextId: context.contextId,
      expected: context.stamp,
      policyRevision: context.manifest.policyRevision,
      accessGeneration: 1,
      attachmentIds: [],
    }),
  ).toMatchObject({ ok: true });
  return context;
}
function execute(
  context: AgentContext,
  name: string,
  input: Record<string, unknown>,
  operationId = name,
) {
  return surface!.execute({
    requestId: operationId,
    sessionId: 'pdf',
    runId: 'run',
    operationId,
    expected: context.stamp,
    call: { id: operationId, name, input },
  });
}
async function endAndUndo() {
  await surface!.endRun({ requestId: 'end', sessionId: 'pdf', runId: 'run', outcome: 'finished' });
  const context = await surface!.inspect({ requestId: 'inspect-new', sessionId: 'pdf' });
  if (!context.ok) throw new Error(context.message);
  return surface!.undo({
    requestId: 'undo',
    sessionId: 'pdf',
    target: { runId: 'run' },
    expected: context.value.stamp,
  });
}

it('PDF agent fills real fields through manual validation and saves exact values', async () => {
  const context = await setup();
  const action = vi.spyOn(formActions, 'setValue');
  const field = readFields(useDocumentStore.getState().doc!, 0).find(
    (field) => field.name === 'Name',
  )!;
  const result = await execute(context, 'pdf_fields_set', {
    page: 1,
    fieldIndex: field.index,
    name: field.name,
    value: 'Ada',
  });
  expect(result).toMatchObject({
    ok: true,
    value: {
      execution: { mutated: true },
      receipts: [expect.objectContaining({ undo: 'selective' })],
    },
  });
  expect(action).toHaveBeenCalledTimes(1);
  const saved = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  try {
    expect(readFields(saved, 0).find((field) => field.name === 'Name')!.value).toBe('Ada');
  } finally {
    saved.dispose();
  }
  expect(await endAndUndo()).toMatchObject({ ok: true, value: { status: 'undone' } });
  expect(
    readFields(useDocumentStore.getState().doc!, 0).find((field) => field.name === 'Name')!.value,
  ).toBe('Before');
});

it('PDF agent does not expose or fill password fields', async () => {
  const context = await setup();
  const list = await execute(context, 'pdf_fields_list', { pages: [1] });
  expect(list.ok).toBe(true);
  expect(JSON.stringify(list)).not.toContain('hidden-sentinel');
  const field = readFields(useDocumentStore.getState().doc!, 0).find(
    (field) => field.name === 'Password',
  )!;
  expect(
    await execute(context, 'pdf_fields_set', {
      page: 1,
      fieldIndex: field.index,
      name: field.name,
      value: 'changed',
    }),
  ).toMatchObject({ ok: false, code: 'forbidden' });
  expect(useHistoryStore.getState().past).toHaveLength(0);
});

it.each(['pdf_notes_add', 'pdf_notes_reply'] as const)(
  'PDF agent selectively undoes %s while retaining a later manual note',
  async (name) => {
    const context = await setup();
    const input =
      name === 'pdf_notes_add'
        ? { page: 1, rect: { left: 350, bottom: 50, right: 370, top: 70 }, contents: 'AI note' }
        : { page: 1, name: 'original-note', contents: 'AI reply' };
    const result = await execute(context, name, input);
    expect(result).toMatchObject({
      ok: true,
      value: { receipts: [expect.objectContaining({ undo: 'selective' })] },
    });
    await annotationActions.create(
      0,
      {
        subtype: ANNOT.TEXT,
        name: 'manual-note',
        contents: 'Later manual note',
        rect: { left: 400, bottom: 50, right: 420, top: 70 },
      },
      false,
    );
    expect(await endAndUndo()).toMatchObject({ ok: true, value: { status: 'undone' } });
    const saved = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
    try {
      expect(
        readAnnotations(saved, 0)
          .filter((note) => note.subtype !== ANNOT.WIDGET)
          .map((note) => note.contents),
      ).toEqual(['Original note', 'Later manual note']);
    } finally {
      saved.dispose();
    }
  },
);

it('PDF agent note undo refuses to delete later manual replies atomically', async () => {
  const context = await setup();
  expect(
    (
      await execute(context, 'pdf_notes_add', {
        page: 1,
        rect: { left: 350, bottom: 50, right: 370, top: 70 },
        contents: 'AI note',
      })
    ).ok,
  ).toBe(true);
  const created = readAnnotations(useDocumentStore.getState().doc!, 0).find(
    (note) => note.contents === 'AI note',
  )!;
  await annotationActions.reply(0, created.index, 'Manual response');
  const before = useDocumentStore.getState().file;
  const history = useHistoryStore.getState().past;
  expect(await endAndUndo()).toMatchObject({ ok: true, value: { status: 'conflict' } });
  expect(useDocumentStore.getState().file).toBe(before);
  expect(useHistoryStore.getState().past).toBe(history);
});

it('PDF agent form caller guard rejects cancellation at reopen with unchanged saved bytes', async () => {
  const context = await setup();
  const before = useDocumentStore.getState().file;
  const original = PdfDocument.open;
  let calls = 0;
  let stop: Promise<unknown> | undefined;
  vi.spyOn(PdfDocument, 'open').mockImplementation(async (...args) => {
    const doc = await original(...args);
    if (++calls === 2)
      stop = surface!.endRun({
        requestId: 'stop',
        sessionId: 'pdf',
        runId: 'run',
        outcome: 'canceled',
      });
    return doc;
  });
  const field = readFields(useDocumentStore.getState().doc!, 0).find(
    (field) => field.name === 'Name',
  )!;
  expect(
    await execute(context, 'pdf_fields_set', {
      page: 1,
      fieldIndex: field.index,
      name: field.name,
      value: 'Ada',
    }),
  ).toMatchObject({ ok: false, code: 'aborted' });
  await stop;
  expect(useDocumentStore.getState().file).toBe(before);
  expect(useHistoryStore.getState().past).toHaveLength(0);
});

it('PDF agent form undo preserves a later unrelated manual note', async () => {
  const context = await setup();
  const field = readFields(useDocumentStore.getState().doc!, 0).find(
    (field) => field.name === 'Name',
  )!;
  expect(
    (
      await execute(context, 'pdf_fields_set', {
        page: 1,
        fieldIndex: field.index,
        name: field.name,
        value: 'Ada',
      })
    ).ok,
  ).toBe(true);
  await annotationActions.create(
    0,
    {
      subtype: ANNOT.TEXT,
      contents: 'Manual work',
      rect: { left: 450, bottom: 50, right: 470, top: 70 },
    },
    false,
  );
  expect(await endAndUndo()).toMatchObject({ ok: true, value: { status: 'undone' } });
  expect(
    readFields(useDocumentStore.getState().doc!, 0).find((field) => field.name === 'Name')!.value,
  ).toBe('Before');
  expect(
    readAnnotations(useDocumentStore.getState().doc!, 0).some(
      (note) => note.contents === 'Manual work',
    ),
  ).toBe(true);
});

it('PDF agent form undo refuses a later manual value without changing bytes or history', async () => {
  const context = await setup();
  const field = readFields(useDocumentStore.getState().doc!, 0).find(
    (field) => field.name === 'Name',
  )!;
  expect(
    (
      await execute(context, 'pdf_fields_set', {
        page: 1,
        fieldIndex: field.index,
        name: field.name,
        value: 'Ada',
      })
    ).ok,
  ).toBe(true);
  await formActions.setValue(0, field.index, 'Manual value');
  const before = useDocumentStore.getState().file;
  const history = useHistoryStore.getState().past;
  expect(await endAndUndo()).toMatchObject({ ok: true, value: { status: 'conflict' } });
  expect(useDocumentStore.getState().file).toBe(before);
  expect(useHistoryStore.getState().past).toBe(history);
});
