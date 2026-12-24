// SPDX-License-Identifier: Apache-2.0
// Two fields never get one name (docs/spec/pdf-form-filling.md, Field names).
import '../engine/helpers/pdfium';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { makeFixture } from '../engine/helpers/fixtures';
import { formScriptPdf } from '../engine/helpers/formScriptFixture';
import { buildClassicPdf } from '../engine/text/pdfFixtures';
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

/** `addr` with the fields `city` and `zip` (in two widgets), and a field `other`. */
function grouped() {
  const widget = (more: string) =>
    `<< /Type /Annot /Subtype /Widget /F 4 /Rect [50 600 250 640] /P 3 0 R /DA (/Helv 12 Tf 0 g) ${more} >>`;
  const bodies = [
    '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R 9 0 R] /DA (/Helv 0 Tf 0 g) >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Annots [5 0 R 7 0 R 8 0 R 9 0 R] >>',
    '<< /T (addr) /Kids [5 0 R 6 0 R] >>',
    widget('/Parent 4 0 R /FT /Tx /T (city) /V (Paris)'),
    '<< /Parent 4 0 R /FT /Tx /T (zip) /V (75000) /Kids [7 0 R 8 0 R] >>',
    widget('/Parent 6 0 R'),
    widget('/Parent 6 0 R'),
    widget('/FT /Tx /T (other) /V (O)'),
  ];
  return buildClassicPdf(
    bodies.map((body, i) => ({ num: i + 1, body })),
    1,
  );
}

it('a field of a group keeps its group when it is renamed, and no field takes the name of one', async () => {
  const rename = async (index: number, name: string) => {
    await documentStore.getState().openBytes({ name: 'form.pdf', bytes: grouped() });
    formStore.getState().select({ pageIndex: 0, index, name: fields()[index]!.name });
    const ok = await formActions.update(0, index, { name });
    expect(formStore.getState().selected?.name).toBe(fields()[index]!.name);
    const said = uiStore.getState().errorDialog?.message;
    uiStore.setState({ errorDialog: null });
    return ok ? values().join(' ') : said;
  };
  const taken = (name: string) => t('forms.nameTaken', { name });
  const post = 'addr.city=Paris addr.post=75000 addr.post=75000 other=O';
  expect(await rename(1, 'post')).toBe(post);
  expect(await rename(1, 'addr.post')).toBe(post);
  expect(await rename(1, 'city')).toBe(taken('addr.city'));
  expect(await rename(1, 'addr.city')).toBe(taken('addr.city'));
  expect(await rename(3, 'addr')).toBe(taken('addr'));
  expect(await rename(3, 'city')).toBe('addr.city=Paris addr.zip=75000 addr.zip=75000 city=O');
  for (const [index, name] of [
    [1, 'home.zip'],
    [3, 'addr.new'],
  ] as const)
    expect(await rename(index, name)).toBe(t('forms.nameDot'));

  const bytes = grouped();
  const update = { op: 'pdf_field_update', page: 1, fieldIndex: 1, name: 'addr.zip' };
  const create = { op: 'pdf_field_create', page: 1, rect: rect(400), type: 'text' };
  for (const [op, said] of [
    [{ ...update, newName: 'city' }, 'already named "addr.city"'],
    [{ ...update, newName: 'home.zip' }, 'dot'],
    [{ ...create, name: 'addr' }, 'already named "addr"'],
    [{ ...create, name: 'addr.new' }, 'dot'],
    [{ ...create, type: 'signature', name: 'addr.new' }, 'dot'],
  ] as const) {
    const result = await applyPdfOps(bytes, [op], { readFile: () => bytes });
    expect(result.ok ? 'done' : result.failure.error).toContain(said);
  }
});

it('a field whose own name has a dot can lose it', async () => {
  const bytes = formScriptPdf([{ name: 'addr.zip', value: '75000' }]);
  await documentStore.getState().openBytes({ name: 'form.pdf', bytes });
  expect(await formActions.update(0, 0, { name: 'addr.zip', flags: 2 })).toBe(true);
  expect(await formActions.update(0, 0, { name: 'addr' })).toBe(true);
  expect(values()).toEqual(['addr=75000']);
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
