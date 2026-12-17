// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import type { PdfAgentSurface } from '@/app/ai/agent-surface';
import { formActions } from '@/app/forms/formActions';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { PdfDocument } from '@/engine/pdfium/document';
import { createField, FIELD, FIELD_FLAG, readFields } from '@/engine/pdfium/forms';
import { extractPageText } from '@/engine/pdfium/text';
import { call, openAgent, saved, send, textPdf } from './helpers/agent-ops';

let agent: PdfAgentSurface | undefined;
afterEach(() => {
  agent?.dispose();
  agent = undefined;
  documentStore.getState().close();
  vi.restoreAllMocks();
});
const rect = (bottom: number) => ({ left: 300, bottom, right: 450, top: bottom + 24 });
const fields = (page = 0) => readFields(documentStore.getState().doc!, page);

async function withField(value = 'Filled') {
  const doc = await PdfDocument.open(await textPdf());
  createField(doc, 0, { type: FIELD.TEXTFIELD, name: 'City', value, rect: rect(500) });
  const bytes = doc.save();
  doc.dispose();
  return openAgent(bytes);
}

it('PDF agent creates form fields through the form commands and undoes the run', async () => {
  agent = await openAgent(await textPdf());
  const create = vi.spyOn(formActions, 'create');
  const replies = await send(agent, 'run', [
    call('pdf_field_create', {
      page: 1,
      type: 'text',
      rect: rect(600),
      name: 'Name',
      required: true,
      multiline: true,
      maxLength: 40,
    }),
    call('pdf_field_create', {
      page: 1,
      type: 'dropdown',
      rect: rect(560),
      name: 'Size',
      options: ['S', 'M', 'L'],
    }),
    call('pdf_field_create', { page: 1, type: 'checkbox', rect: rect(520), name: 'Agree' }),
    call('pdf_field_create', { page: 2, type: 'signature', rect: rect(100), name: 'Sign here' }),
  ]);
  expect(replies.map((reply) => reply.ok && reply.value.mutated)).toEqual([true, true, true, true]);
  expect(create).toHaveBeenCalledTimes(3);
  expect(historyStore.getState().past.map((entry) => entry.run)).toEqual(Array(4).fill('run'));
  const [text, dropdown, checkbox] = await saved((doc) => readFields(doc, 0));
  expect(text).toMatchObject({ name: 'Name', type: FIELD.TEXTFIELD, required: true, maxLen: 40 });
  expect(text!.flags & FIELD_FLAG.MULTILINE).toBeTruthy();
  expect(dropdown).toMatchObject({ name: 'Size', type: FIELD.COMBOBOX });
  expect(dropdown!.options?.map((option) => option.label)).toEqual(['S', 'M', 'L']);
  expect(checkbox).toMatchObject({ name: 'Agree', type: FIELD.CHECKBOX });
  expect(await saved((doc) => readFields(doc, 1))).toMatchObject([
    { name: 'Sign here', type: FIELD.SIGNATURE },
  ]);
  expect(await agent.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
  expect(fields(0)).toHaveLength(0);
  expect(fields(1)).toHaveLength(0);
});

it('PDF agent fills a multi-select list it created earlier in the same batch', async () => {
  agent = await openAgent(await textPdf());
  const [created, filled] = await send(agent, 'run', [
    call('pdf_field_create', {
      page: 1,
      name: 'Colours',
      type: 'list',
      rect: rect(500),
      options: ['Red', 'Green', 'Blue'],
      multiSelect: true,
    }),
    call('pdf_fields_set', { page: 1, fieldIndex: 0, name: 'Colours', value: ['Red', 'Blue'] }),
  ]);
  expect(created).toMatchObject({ ok: true });
  expect(filled).toMatchObject({ ok: true });
  const [list] = await saved((doc) => readFields(doc, 0));
  expect(list!.options?.filter((o) => o.selected).map((o) => o.label)).toEqual(['Red', 'Blue']);
});

it('PDF agent refuses field arguments that do not suit the field type', async () => {
  agent = await openAgent(await textPdf());
  const replies = await send(agent, 'run', [
    call('pdf_field_create', { page: 1, type: 'checkbox', rect: rect(600), options: ['A'] }),
    call('pdf_field_create', { page: 1, type: 'list', rect: rect(600), multiline: true }),
    call('pdf_field_create', { page: 1, type: 'signature', rect: rect(600), required: true }),
    call('pdf_field_create', { page: 1, type: 'text', rect: { ...rect(600), right: 0 } }),
    call('pdf_field_create', { page: 1, type: 'button', rect: rect(600) }),
  ]);
  expect(replies.map((reply) => !reply.ok && reply.code)).toEqual(Array(5).fill('invalid'));
  expect(historyStore.getState().past).toHaveLength(0);
});

it("PDF agent sets a field's colours and type flags as the field properties panel does", async () => {
  agent = await withField();
  const [field] = fields();
  const identity = { page: 1, fieldIndex: field!.index, name: 'City' };
  const update = vi.spyOn(formActions, 'update');
  const [styled, unbordered, wrongKind] = await send(agent, 'style', [
    call('pdf_field_update', {
      ...identity,
      textColor: '#1565c0',
      borderColor: '#ff0000',
      backgroundColor: '#ffeb3b',
      password: true,
      comb: true,
      maxLength: 6,
    }),
    call('pdf_field_update', { ...identity, borderColor: 'none' }),
    call('pdf_field_update', { ...identity, multiSelect: true }),
  ]);
  expect([styled, unbordered].map((reply) => reply.ok)).toEqual([true, true]);
  expect(wrongKind).toMatchObject({ ok: false, code: 'invalid' });
  expect(update).toHaveBeenCalledTimes(2);
  const [saved0] = await saved((doc) => readFields(doc, 0));
  expect(saved0).toMatchObject({
    textColor: { r: 0x15, g: 0x65, b: 0xc0 },
    borderColor: null,
    backgroundColor: { r: 0xff, g: 0xeb, b: 0x3b },
    maxLen: 6,
  });
  expect(saved0!.flags & (FIELD_FLAG.PASSWORD | FIELD_FLAG.COMB)).toBe(
    FIELD_FLAG.PASSWORD | FIELD_FLAG.COMB,
  );
});

it('PDF agent never unmasks a filled password field', async () => {
  agent = await withField();
  const [field] = fields();
  const identity = { page: 1, fieldIndex: field!.index, name: 'City' };
  const [masked] = await send(agent, 'mask', [
    call('pdf_field_update', { ...identity, password: true }),
  ]);
  expect(masked).toMatchObject({ ok: true });
  const [unmasked] = await send(agent, 'unmask', [
    call('pdf_field_update', { ...identity, password: false }),
  ]);
  expect(unmasked).toMatchObject({ ok: false, code: 'invalid' });
});

it('PDF agent edits, deletes, resets and flattens fields through the form commands', async () => {
  agent = await withField();
  const [field] = fields();
  const identity = { page: 1, fieldIndex: field!.index, name: 'City' };
  const [updated, wrongName, nothing] = await send(agent, 'edit', [
    call('pdf_field_update', {
      ...identity,
      newName: 'Town',
      readOnly: true,
      tooltip: 'Your town',
    }),
    call('pdf_field_delete', { ...identity, name: 'Elsewhere' }),
    call('pdf_field_update', identity),
  ]);
  expect(updated).toMatchObject({ ok: true, value: { mutated: true } });
  expect(wrongName).toMatchObject({ ok: false, code: 'invalid' });
  expect(nothing).toMatchObject({ ok: false, code: 'invalid' });
  expect(fields()[0]).toMatchObject({ name: 'Town', readOnly: true });
  expect(await saved((doc) => readFields(doc, 0))).toMatchObject([
    { name: 'Town', readOnly: true },
  ]);
  expect(await agent.undoRun({ runId: 'edit' })).toEqual({ ok: true, value: 'undone' });
  expect(fields()[0]).toMatchObject({ name: 'City', readOnly: false });

  const [reset] = await send(agent, 'reset', [call('pdf_fields_reset')]);
  expect(reset).toMatchObject({ ok: true, value: { mutated: true } });
  expect(fields()[0]!.value).toBe('');
  expect(await agent.undoRun({ runId: 'reset' })).toEqual({ ok: true, value: 'undone' });
  expect(fields()[0]!.value).toBe('Filled');

  const [deleted] = await send(agent, 'delete', [call('pdf_field_delete', identity)]);
  expect(deleted).toMatchObject({ ok: true, value: { mutated: true } });
  expect(fields()).toHaveLength(0);
  expect(await saved((doc) => readFields(doc, 0))).toHaveLength(0);
  expect(await agent.undoRun({ runId: 'delete' })).toEqual({ ok: true, value: 'undone' });
  expect(fields()).toMatchObject([{ name: 'City', value: 'Filled' }]);
  expect(await saved((doc) => readFields(doc, 0))).toMatchObject([
    { name: 'City', value: 'Filled' },
  ]);

  const [flattened] = await send(agent, 'flatten', [call('pdf_fields_flatten')]);
  expect(flattened).toMatchObject({ ok: true, value: { mutated: true } });
  expect(fields()).toHaveLength(0);
  expect(await saved((doc) => extractPageText(doc, 0))).toContain('Filled');
  expect(await agent.undoRun({ runId: 'flatten' })).toEqual({ ok: true, value: 'undone' });
  expect(fields()).toHaveLength(1);
});
