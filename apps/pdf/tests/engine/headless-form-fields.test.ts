// SPDX-License-Identifier: Apache-2.0
// Form field authoring without the editor (docs/spec/pdf-agent.md, Command line and MCP): each
// batch is checked by reopening its PDF.
import { expect, it } from 'vitest';
import { applyPdfOps } from '@/headless/apply';
import { PdfDocument } from '@/engine/pdfium/document';
import { FIELD, FIELD_FLAG, readFields } from '@/engine/pdfium/forms';
import { createSelfSignedId, signDocument } from '@/engine/sign';
import { makeFixture } from './helpers/fixtures';

const env = { readFile: () => new Uint8Array() };
const rect = (bottom: number) => ({ left: 300, bottom, right: 450, top: bottom + 24 });

async function apply(bytes: Uint8Array, ops: unknown[]) {
  const result = await applyPdfOps(bytes, ops, env);
  if (!result.ok) throw new Error(JSON.stringify(result.failure));
  return result.bytes!;
}
async function fields(bytes: Uint8Array) {
  const doc = await PdfDocument.open(bytes);
  try {
    return readFields(doc, 0);
  } finally {
    doc.dispose();
  }
}

it('pdf apply creates, fills, renames, restyles and deletes form fields', async () => {
  const made = await apply(await makeFixture('text'), [
    {
      op: 'pdf_field_create',
      page: 1,
      type: 'text',
      rect: rect(600),
      name: 'Name',
      required: true,
      maxLength: 40,
    },
    {
      op: 'pdf_field_create',
      page: 1,
      type: 'dropdown',
      rect: rect(560),
      name: 'Size',
      options: ['S', 'M'],
    },
    { op: 'pdf_field_create', page: 1, type: 'signature', rect: rect(500) },
    { op: 'pdf_field_create', page: 1, type: 'signature', rect: rect(460) },
    { op: 'pdf_fields_set', page: 1, fieldIndex: 0, name: 'Name', value: 'Ada' },
  ]);
  const [text, size, ...signatures] = await fields(made);
  expect(text).toMatchObject({
    name: 'Name',
    type: FIELD.TEXTFIELD,
    value: 'Ada',
    required: true,
    maxLen: 40,
  });
  expect(size!.options?.map((option) => option.label)).toEqual(['S', 'M']);
  expect(signatures).toMatchObject([
    { name: 'Signature1', type: FIELD.SIGNATURE },
    { name: 'Signature2', type: FIELD.SIGNATURE },
  ]);

  const changed = await apply(made, [
    {
      op: 'pdf_field_update',
      page: 1,
      fieldIndex: 0,
      name: 'Name',
      newName: 'Full name',
      tooltip: 'As on your passport',
      textColor: '#1565c0',
      multiline: true,
    },
    { op: 'pdf_fields_set', page: 1, fieldIndex: 0, name: 'Full name', value: 'Grace' },
    { op: 'pdf_field_delete', page: 1, fieldIndex: 1, name: 'Size' },
  ]);
  const after = await fields(changed);
  expect(after.map((field) => field.name)).toEqual(['Full name', 'Signature1', 'Signature2']);
  expect(after[0]).toMatchObject({
    value: 'Grace',
    alternateName: 'As on your passport',
    textColor: { r: 0x15, g: 0x65, b: 0xc0 },
  });
  expect(after[0]!.flags & FIELD_FLAG.MULTILINE).toBeTruthy();
});

it('pdf apply sets a radio group and a list made in the same batch', async () => {
  const radio = (bottom: number, exportValue: string) => ({
    op: 'pdf_field_create',
    page: 1,
    type: 'radio',
    rect: rect(bottom),
    name: 'Plan',
    exportValue,
  });
  const made = await apply(await makeFixture('text'), [
    radio(600, 'free'),
    radio(560, 'paid'),
    {
      op: 'pdf_field_create',
      page: 1,
      type: 'list',
      rect: rect(480),
      name: 'Days',
      options: ['Mon', 'Tue', 'Wed'],
      multiSelect: true,
    },
    { op: 'pdf_fields_set', page: 1, fieldIndex: 1, name: 'Plan', value: true },
    { op: 'pdf_fields_set', page: 1, fieldIndex: 2, name: 'Days', value: ['Mon', 'Wed'] },
  ]);
  const [free, paid, days] = await fields(made);
  expect([free!.checked, paid!.checked, paid!.value]).toEqual([false, true, 'paid']);
  expect(days!.options!.filter((o) => o.selected).map((o) => o.label)).toEqual(['Mon', 'Wed']);
});

it('Reset empties a form that has lists of several choices, filled, empty or read-only', async () => {
  const list = (name: string, bottom: number, multiSelect = true) => ({
    op: 'pdf_field_create',
    page: 1,
    type: 'list',
    rect: rect(bottom),
    name,
    options: ['Cheese', 'Olives', 'Basil'],
    multiSelect,
  });
  const set = { op: 'pdf_fields_set', page: 1 };
  const filled = await apply(await makeFixture('text'), [
    { op: 'pdf_field_create', page: 1, type: 'text', rect: rect(600), name: 'Name', value: 'Ada' },
    list('Toppings', 540),
    list('Empty', 480),
    list('Locked', 420),
    list('One', 360, false),
    { ...set, fieldIndex: 1, name: 'Toppings', value: ['Cheese', 'Basil'] },
    { ...set, fieldIndex: 3, name: 'Locked', value: ['Olives'] },
    { ...set, fieldIndex: 4, name: 'One', value: ['Olives'] },
    { op: 'pdf_field_update', page: 1, fieldIndex: 3, name: 'Locked', readOnly: true },
  ]);
  const values = async (bytes: Uint8Array) =>
    (await fields(bytes)).map(({ value, options }) =>
      options?.length ? options.filter((o) => o.selected).map((o) => o.label) : value,
    );
  expect(await values(filled)).toEqual(['Ada', ['Cheese', 'Basil'], [], ['Olives'], ['Olives']]);
  const reset = await apply(filled, [{ op: 'pdf_fields_reset' }]);
  expect(await values(reset)).toEqual(['', [], [], [], []]);
});

it('pdf apply takes the value of a deleted field out of the file', async () => {
  const holds = (bytes: Uint8Array) => Buffer.from(bytes).includes('SECRETVALUE');
  const create = { op: 'pdf_field_create', page: 1, type: 'text' };
  const made = await apply(await makeFixture('text'), [
    { ...create, rect: rect(600), name: 'Gone', value: 'SECRETVALUE' },
    { ...create, rect: rect(560), name: 'Stay' },
  ]);
  expect(holds(made)).toBe(true);
  const after = await apply(made, [
    { op: 'pdf_field_delete', page: 1, fieldIndex: 0, name: 'Gone' },
  ]);
  expect(holds(after)).toBe(false);
  expect((await fields(after)).map((field) => field.name)).toEqual(['Stay']);
});

it('pdf apply names the op whose tooltip a signed PDF cannot take', async () => {
  const text = (name: string, bottom: number) => ({
    op: 'pdf_field_create',
    page: 1,
    type: 'text',
    rect: rect(bottom),
    name,
  });
  const { id } = await createSelfSignedId({ name: 'Test', password: 'test', days: 1 });
  const signed = await signDocument(await apply(await makeFixture('text'), [text('A', 600)]), {
    id,
    pageIndex: 0,
  });
  for (const op of [
    { ...text('C', 520), tooltip: 'x' },
    { op: 'pdf_field_update', page: 1, fieldIndex: 0, name: 'A', tooltip: 'x' },
  ]) {
    const result = await applyPdfOps(signed, [text('B', 560), op, text('D', 480)], env);
    expect(result.ok ? 'applied' : result.failure).toMatchObject({
      index: 1,
      op: op.op,
      error: expect.stringMatching(/tooltip/),
    });
  }
});

it('pdf apply refuses field arguments as the PDF assistant does', async () => {
  const bytes = await makeFixture('text');
  const refusal = async (op: object) => {
    const result = await applyPdfOps(bytes, [op], env);
    return result.ok ? 'applied' : result.failure.error;
  };
  const create = { op: 'pdf_field_create', page: 1, rect: rect(600) };
  expect(await refusal({ ...create, type: 'checkbox', options: ['A'] })).toMatch(/options suit/);
  expect(await refusal({ ...create, type: 'list', multiline: true })).toMatch(/no multiline/);
  expect(await refusal({ ...create, type: 'text', value: 'abcd', maxLength: 3 })).toMatch(
    /limit of 3 characters/,
  );
  expect(await refusal({ ...create, type: 'text', page: 99 })).toMatch(/past the end/);
  expect(await refusal({ op: 'pdf_field_delete', page: 1, fieldIndex: 0, name: 'Nobody' })).toMatch(
    /No field has that page/,
  );
});
