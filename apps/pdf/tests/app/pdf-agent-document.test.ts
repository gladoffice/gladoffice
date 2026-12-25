// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { createField, FIELD, FIELD_FLAG, readFields } from '@/engine/pdfium/forms';
import { ANNOT, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { createPdfAgentSurface, type PdfAgentSurface } from '@/app/ai/agent-surface';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { formActions } from '@/app/forms/formActions';
import { pageActions } from '@/app/document/pageActions';

let surface: PdfAgentSurface | undefined;
afterEach(() => {
  surface?.dispose();
  surface = undefined;
  documentStore.getState().close();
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
  createField(doc, 0, {
    type: FIELD.TEXTFIELD,
    name: 'full_name',
    alternateName: 'Full name',
    rect: { left: 50, bottom: 150, right: 200, top: 180 },
  });
  createAnnotation(doc, 0, {
    subtype: ANNOT.TEXT,
    name: 'original-note',
    contents: 'Original note',
    rect: { left: 300, bottom: 50, right: 320, top: 70 },
  });
  const bytes = doc.save();
  doc.dispose();
  await documentStore.getState().openBytes({ name: 'forms-notes.pdf', bytes });
  surface = createPdfAgentSurface();
  await surface.inspect({});
  expect(await surface.beginRun({ runId: 'run', attachmentIds: [] })).toMatchObject({ ok: true });
}
const execute = (name: string, input: Record<string, unknown>) =>
  surface!.execute({ runId: 'run', call: { id: name, name, input } });
const field = (name: string) =>
  readFields(documentStore.getState().doc!, 0).find((item) => item.name === name)!;

it('PDF agent fills real fields through manual validation and saves exact values', async () => {
  await setup();
  const action = vi.spyOn(formActions, 'setValue');
  const target = field('Name');
  expect(
    await execute('pdf_fields_set', {
      page: 1,
      fieldIndex: target.index,
      name: target.name,
      value: 'Ada',
    }),
  ).toMatchObject({ ok: true, value: { mutated: true } });
  expect(action).toHaveBeenCalledTimes(1);
  const saved = await PdfDocument.open(documentStore.getState().file!.bytes);
  try {
    expect(readFields(saved, 0).find((item) => item.name === 'Name')!.value).toBe('Ada');
  } finally {
    saved.dispose();
  }
  await surface!.endRun({ runId: 'run' });
  expect(await surface!.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
  expect(field('Name').value).toBe('Before');
});

// docs/spec/pdf-agent.md, summaries: a fill names the field as the form labels it
it('a PDF fill step names the field by its label, not its id', async () => {
  await setup();
  const fill = (target: { index: number; name: string }) =>
    execute('pdf_fields_set', {
      page: 1,
      fieldIndex: target.index,
      name: target.name,
      value: 'Ada',
    });
  expect(await fill(field('full_name'))).toMatchObject({
    ok: true,
    value: { summary: 'Filled Full name' },
  });
  // a field without a label keeps its name
  expect(await fill(field('Name'))).toMatchObject({ ok: true, value: { summary: 'Filled Name' } });
});

it('PDF agent does not expose or fill password fields', async () => {
  await setup();
  const list = await execute('pdf_fields_list', { pages: [1] });
  expect(list.ok).toBe(true);
  expect(JSON.stringify(list)).not.toContain('hidden-sentinel');
  const target = field('Password');
  expect(
    await execute('pdf_fields_set', {
      page: 1,
      fieldIndex: target.index,
      name: target.name,
      value: 'changed',
    }),
  ).toMatchObject({ ok: false, code: 'forbidden' });
  expect(historyStore.getState().past).toHaveLength(0);
});

it('page numbers after a manual edit are refused until the agent reads again', async () => {
  await setup();
  expect(await surface!.endRun({ runId: 'run' })).toMatchObject({ ok: true });
  expect(await surface!.inspect({})).toMatchObject({ ok: true });
  expect(await surface!.beginRun({ runId: 'run', attachmentIds: [] })).toMatchObject({ ok: true });
  const pages = documentStore.getState().pages.length;
  // the person puts a blank page first: page 1 is page 2 now
  expect(await pageActions.insertBlank(0)).toBe(true);
  const refused = await execute('pdf_pages_delete', { pages: [1] });
  expect(refused).toMatchObject({ ok: false, code: 'stale' });
  expect(!refused.ok && refused.message).toContain('Read the document again');
  expect(documentStore.getState().pages).toHaveLength(pages + 1);
  expect(await execute('pdf_pages_list', { pages: [1, 2] })).toMatchObject({ ok: true });
  const rotate = { pages: [2], quarterTurns: 1 };
  expect(await execute('pdf_pages_rotate', rotate)).toMatchObject({ value: { mutated: true } });
  // the run's own edits never count
  expect(await execute('pdf_pages_delete', { pages: [1] })).toMatchObject({
    value: { mutated: true },
  });
  expect(documentStore.getState().pages).toHaveLength(pages);
});

it('a form field the person filled is not filled over until the agent read it', async () => {
  await setup();
  const target = field('Name');
  expect(await formActions.setValue(0, target.index, 'Typed by hand')).toBe(true);
  const fill = () =>
    execute('pdf_fields_set', { page: 1, fieldIndex: target.index, name: 'Name', value: 'Ada' });
  expect(await fill()).toMatchObject({ ok: false, code: 'stale' });
  expect(await fill()).toMatchObject({ ok: false, code: 'stale' });
  expect(field('Name').value).toBe('Typed by hand');
  expect(await execute('pdf_fields_list', { pages: [1] })).toMatchObject({ ok: true });
  expect(await fill()).toMatchObject({ ok: true, value: { mutated: true } });
});

it('PDF agent adds and replies to notes as one undoable run', async () => {
  await setup();
  expect(
    await execute('pdf_notes_add', {
      page: 1,
      rect: { left: 350, bottom: 50, right: 370, top: 70 },
      contents: 'AI note',
    }),
  ).toMatchObject({ ok: true, value: { mutated: true } });
  expect(
    await execute('pdf_notes_reply', { page: 1, name: 'original-note', contents: 'AI reply' }),
  ).toMatchObject({ ok: true, value: { mutated: true } });
  expect(
    await execute('pdf_notes_reply', { page: 1, name: 'missing', contents: 'Nowhere' }),
  ).toMatchObject({ ok: false, code: 'invalid' });
  const notes = () =>
    readAnnotations(documentStore.getState().doc!, 0)
      .filter((note) => note.subtype !== ANNOT.WIDGET)
      .map((note) => note.contents);
  expect(notes()).toEqual(expect.arrayContaining(['Original note', 'AI note', 'AI reply']));
  await surface!.endRun({ runId: 'run' });
  expect(await surface!.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
  expect(notes()).toEqual(['Original note']);
});
