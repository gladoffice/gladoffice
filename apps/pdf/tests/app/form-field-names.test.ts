// SPDX-License-Identifier: Apache-2.0
// Two fields never get one name (docs/spec/pdf-form-filling.md, Field names).
import '../engine/helpers/pdfium';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { makeFixture } from '../engine/helpers/fixtures';
import type { PdfAgentSurface } from '@/app/ai/agent-surface';
import { formActions, formStore } from '@/app/forms/formActions';
import { initI18n, t } from '@/app/i18n.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { uiStore } from '@/app/stores/uiStore';
import { PdfDocument } from '@/engine/pdfium/document';
import { createField, FIELD, readFields } from '@/engine/pdfium/forms';
import { applyPdfOps } from '@/headless/apply';
import { call, openAgent, send } from './helpers/agent-ops';

let agent: PdfAgentSurface | undefined;
beforeAll(() => initI18n());
afterEach(() => {
  agent?.dispose();
  agent = undefined;
  uiStore.setState({ errorDialog: null });
  documentStore.getState().close();
});

const rect = (bottom: number) => ({ left: 100, bottom, right: 300, top: bottom + 24 });
async function form() {
  const doc = await PdfDocument.open(await makeFixture('text'));
  createField(doc, 0, { type: FIELD.TEXTFIELD, name: 'Name', rect: rect(100), value: 'Ada' });
  createField(doc, 0, { type: FIELD.TEXTFIELD, name: 'City', rect: rect(200), value: 'Paris' });
  createField(doc, 0, { type: FIELD.RADIOBUTTON, name: 'Pay', rect: rect(300), exportValue: 'A' });
  const bytes = doc.save();
  doc.dispose();
  return bytes;
}
const fields = () => readFields(documentStore.getState().doc!, 0);
const values = () => fields().map(({ name, value }) => `${name}=${value}`);

it('a new or renamed field is refused the name of another, with a sentence, and stays selected', async () => {
  await documentStore.getState().openBytes({ name: 'form.pdf', bytes: await form() });
  const city = fields().find(({ name }) => name === 'City')!;
  const selected = { pageIndex: 0, index: city.index, name: 'City' };
  formStore.getState().select(selected);
  expect(await formActions.update(0, city.index, { name: ' Name ' })).toBe(false);
  const message = t('forms.nameTaken', { name: 'Name' });
  expect(uiStore.getState().errorDialog?.message).toBe(message);
  expect(formStore.getState().selected).toEqual(selected);
  uiStore.setState({ errorDialog: null });
  const type = FIELD.CHECKBOX;
  expect(await formActions.create(0, { type, name: 'Name', rect: rect(400) })).toBe(false);
  expect(uiStore.getState().errorDialog?.message).toBe(message);
  expect(values()).toEqual(['Name=Ada', 'City=Paris', 'Pay=']);
  expect(historyStore.getState().past).toHaveLength(0);

  uiStore.setState({ errorDialog: null });
  // its own name is no other's, and the buttons of a group share theirs
  expect(await formActions.update(0, city.index, { name: 'City', flags: 2 })).toBe(true);
  const button = { type: FIELD.RADIOBUTTON, name: 'Pay', rect: rect(400), exportValue: 'B' };
  expect(await formActions.create(0, button)).toBe(true);
  formStore.getState().select(selected);
  expect(await formActions.update(0, city.index, { name: 'Town' })).toBe(true);
  expect(formStore.getState().selected?.name).toBe('Town');
  expect(values()).toEqual(['Name=Ada', 'Town=Paris', 'Pay=', 'Pay=']);
});

it('the assistant and the command line are told that the name is taken', async () => {
  const bytes = await form();
  const place = { page: 1, rect: rect(400) };
  const ops = [
    { op: 'pdf_field_create', ...place, type: 'text', name: 'Name' },
    { op: 'pdf_field_create', ...place, type: 'signature', name: 'Name' },
    { op: 'pdf_field_update', page: 1, fieldIndex: 1, name: 'City', newName: 'Name' },
  ];
  const said = expect.stringContaining('already named "Name"');
  for (const op of ops) {
    const result = await applyPdfOps(bytes, [op], { readFile: () => bytes });
    expect(result.ok ? 'done' : result.failure.error, op.op).toEqual(said);
  }
  agent = await openAgent(bytes);
  const replies = await send(
    agent,
    'run',
    ops.map(({ op, ...input }) => call(op, input)),
  );
  expect(replies).toMatchObject(ops.map(() => ({ ok: false, code: 'invalid', message: said })));
  expect(uiStore.getState().errorDialog).toBeNull();
  expect(values()).toEqual(['Name=Ada', 'City=Paris', 'Pay=']);
});
