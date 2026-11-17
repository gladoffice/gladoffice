// SPDX-License-Identifier: Apache-2.0
// The PDF agent's read tools return what the document holds (docs/spec/pdf-agent.md).
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import type { PdfAgentSurface } from '@/app/ai/agent-surface';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { PdfDocument } from '@/engine/pdfium/document';
import { ANNOT, addReply, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { createField, FIELD, FIELD_FLAG } from '@/engine/pdfium/forms';
import { writeMetadata } from '@/engine/pdfium/metadata';
import { call, openAgent, send, textPdf } from './helpers/agent-ops';

let agent: PdfAgentSurface | undefined;
afterEach(() => {
  agent?.dispose();
  agent = undefined;
  documentStore.getState().close();
  vi.restoreAllMocks();
});

async function edit(change: (doc: PdfDocument) => void): Promise<Uint8Array> {
  const doc = await PdfDocument.open(await textPdf());
  try {
    change(doc);
    return doc.save();
  } finally {
    doc.dispose();
  }
}
const output = (reply: Awaited<ReturnType<typeof send>>[number] | undefined) => {
  expect(reply).toMatchObject({ ok: true });
  return JSON.parse(reply!.ok ? reply!.value.output : 'null');
};

it('PDF agent pdf_notes_list returns the notes of the asked pages with names and reply links', async () => {
  const bytes = await edit((doc) => {
    createAnnotation(doc, 0, {
      subtype: ANNOT.TEXT,
      name: 'first-note',
      contents: 'Check the date',
      author: 'Ada',
      rect: { left: 300, bottom: 50, right: 320, top: 70 },
    });
    const parent = readAnnotations(doc, 0).find((note) => note.name === 'first-note')!;
    addReply(doc, 0, parent.index, 'Date is fine', 'Bob');
    createAnnotation(doc, 1, {
      subtype: ANNOT.TEXT,
      name: 'second-page-note',
      contents: 'Second page',
      rect: { left: 10, bottom: 10, right: 30, top: 30 },
    });
  });
  agent = await openAgent(bytes);
  const [first, both, invalid] = await send(agent, 'notes', [
    call('pdf_notes_list', { pages: [1] }),
    call('pdf_notes_list', { pages: [2, 1] }),
    call('pdf_notes_list', { pages: [3] }),
  ]);
  const notes = output(first);
  expect(notes.truncated).toBe(false);
  expect(notes.items).toEqual([
    expect.objectContaining({
      page: 1,
      name: 'first-note',
      subtype: ANNOT.TEXT,
      contents: 'Check the date',
      author: 'Ada',
      rect: expect.objectContaining({ left: 300, top: 70 }),
    }),
    expect.objectContaining({
      page: 1,
      contents: 'Date is fine',
      author: 'Bob',
      inReplyTo: 'first-note',
    }),
  ]);
  expect(notes.items[0].inReplyTo).toBeUndefined();
  expect(
    output(both).items.map((note: { page: number; contents: string }) => [
      note.page,
      note.contents,
    ]),
  ).toEqual([
    [2, 'Second page'],
    [1, 'Check the date'],
    [1, 'Date is fine'],
  ]);
  expect(invalid).toMatchObject({ ok: false, code: 'invalid' });
  expect(historyStore.getState().past).toHaveLength(0);
});

it('PDF agent pdf_notes_reply links the reply to the named note', async () => {
  const bytes = await edit((doc) =>
    createAnnotation(doc, 0, {
      subtype: ANNOT.TEXT,
      name: 'parent-note',
      contents: 'Parent',
      rect: { left: 300, bottom: 50, right: 320, top: 70 },
    }),
  );
  agent = await openAgent(bytes);
  const [replied, listed] = await send(agent, 'reply', [
    call('pdf_notes_reply', { page: 1, name: 'parent-note', contents: 'Agreed' }),
    call('pdf_notes_list', { pages: [1] }),
  ]);
  expect(replied).toMatchObject({ ok: true, value: { mutated: true } });
  expect(output(listed).items).toEqual([
    expect.objectContaining({ name: 'parent-note', contents: 'Parent' }),
    expect.objectContaining({ contents: 'Agreed', inReplyTo: 'parent-note' }),
  ]);
  expect(await agent.undoRun({ runId: 'reply' })).toEqual({ ok: true, value: 'undone' });
  expect(readAnnotations(documentStore.getState().doc!, 0).map((note) => note.contents)).toEqual([
    'Parent',
  ]);
});

it('PDF agent pdf_metadata_read returns the document properties without custom entries', async () => {
  const bytes = await edit((doc) =>
    writeMetadata(doc, {
      title: 'Annual report',
      author: 'Ada Lovelace',
      subject: 'Finance',
      keywords: 'budget, 2026',
      creator: 'Writer',
    }),
  );
  agent = await openAgent(bytes);
  const [reply, extra] = await send(agent, 'meta', [
    call('pdf_metadata_read'),
    call('pdf_metadata_read', { title: 'x' }),
  ]);
  const metadata = output(reply);
  expect(metadata).toMatchObject({
    title: 'Annual report',
    author: 'Ada Lovelace',
    subject: 'Finance',
    keywords: 'budget, 2026',
    creator: 'Writer',
  });
  expect(metadata).not.toHaveProperty('custom');
  for (const value of Object.values(metadata)) expect(typeof value).toBe('string');
  expect(extra).toMatchObject({ ok: false, code: 'invalid' });
});

it('PDF agent pdf_decorations_list returns each saved group with its kind and one-based pages', async () => {
  agent = await openAgent(await textPdf());
  const [empty, watermark, header, listed] = await send(agent, 'decorations', [
    call('pdf_decorations_list'),
    call('pdf_watermark_add', { pages: [2], text: 'DRAFT', opacity: 0.3, rotation: 45 }),
    call('pdf_header_footer_add', {
      pages: [1, 2],
      header: 'Report',
      footer: '',
      margin: 30,
      size: 10,
    }),
    call('pdf_decorations_list'),
  ]);
  expect(output(empty)).toEqual([]);
  expect(watermark).toMatchObject({ ok: true, value: { mutated: true } });
  expect(header).toMatchObject({ ok: true, value: { mutated: true } });
  const groups = output(listed) as { id: string; kind: string; pages: number[] }[];
  expect(groups.map(({ kind, pages }) => ({ kind, pages }))).toEqual(
    expect.arrayContaining([
      { kind: 'watermark', pages: [2] },
      { kind: 'header-footer', pages: [1, 2] },
    ]),
  );
  expect(groups).toHaveLength(2);
  for (const group of groups) expect(group.id).toMatch(/^[0-9a-f-]{36}$/);
  // the listed identity is what pdf_decoration_remove takes
  const watermarkId = groups.find((group) => group.kind === 'watermark')!.id;
  const [removed, after] = await send(agent, 'remove', [
    call('pdf_decoration_remove', { groupId: watermarkId }),
    call('pdf_decorations_list'),
  ]);
  expect(removed).toMatchObject({ ok: true, value: { mutated: true } });
  expect(output(after).map((group: { kind: string }) => group.kind)).toEqual(['header-footer']);
});

it('PDF agent pdf_fields_list lists each field of the asked pages with its index, name, type and value', async () => {
  const bytes = await edit((doc) => {
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      name: 'Name',
      value: 'Ada',
      rect: { left: 50, bottom: 50, right: 200, top: 80 },
    });
    createField(doc, 0, {
      type: FIELD.CHECKBOX,
      name: 'Agree',
      rect: { left: 50, bottom: 100, right: 70, top: 120 },
    });
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      name: 'Pin',
      value: 'secret-pin',
      flags: FIELD_FLAG.PASSWORD,
      rect: { left: 50, bottom: 150, right: 200, top: 180 },
    });
    createField(doc, 1, {
      type: FIELD.TEXTFIELD,
      name: 'City',
      value: 'Paris',
      rect: { left: 50, bottom: 50, right: 200, top: 80 },
    });
  });
  agent = await openAgent(bytes);
  const [first, second] = await send(agent, 'fields', [
    call('pdf_fields_list', { pages: [1] }),
    call('pdf_fields_list', { pages: [2] }),
  ]);
  const fields = output(first).items as Record<string, unknown>[];
  expect(fields.map((field) => [field.page, field.name, field.type])).toEqual([
    [1, 'Name', FIELD.TEXTFIELD],
    [1, 'Agree', FIELD.CHECKBOX],
    [1, 'Pin', FIELD.TEXTFIELD],
  ]);
  expect(fields[0]).toMatchObject({ value: 'Ada', readOnly: false });
  expect(fields[1]).toMatchObject({ checked: false });
  expect(fields[2]!.value).toBeUndefined();
  expect(JSON.stringify(fields)).not.toContain('secret-pin');
  // the listed fieldIndex is the one pdf_fields_set takes
  for (const field of fields) expect(Number.isInteger(field.fieldIndex)).toBe(true);
  const [filled, relisted] = await send(agent, 'fill', [
    call('pdf_fields_set', {
      page: 1,
      fieldIndex: fields[0]!.fieldIndex,
      name: 'Name',
      value: 'Grace',
    }),
    call('pdf_fields_list', { pages: [1] }),
  ]);
  expect(filled).toMatchObject({ ok: true, value: { mutated: true } });
  expect(output(relisted).items[0]).toMatchObject({ name: 'Name', value: 'Grace' });
  expect(output(second).items).toEqual([
    expect.objectContaining({ page: 2, name: 'City', value: 'Paris' }),
  ]);
});
