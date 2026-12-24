// SPDX-License-Identifier: Apache-2.0
// Form field authoring without the editor (docs/spec/pdf-agent.md, Command line and MCP): each
// batch is checked by reopening its PDF.
import { expect, it } from 'vitest';
import { applyPdfOps } from '@/headless/apply';
import { PdfDocument } from '@/engine/pdfium/document';
import { FIELD, FIELD_FLAG, readFields } from '@/engine/pdfium/forms';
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

it('pdf apply refuses field arguments as the PDF assistant does', async () => {
  const bytes = await makeFixture('text');
  const refusal = async (op: object) => {
    const result = await applyPdfOps(bytes, [op], env);
    return result.ok ? 'applied' : result.failure.error;
  };
  const create = { op: 'pdf_field_create', page: 1, rect: rect(600) };
  expect(await refusal({ ...create, type: 'checkbox', options: ['A'] })).toMatch(/options suit/);
  expect(await refusal({ ...create, type: 'list', multiline: true })).toMatch(/no multiline/);
  expect(await refusal({ ...create, type: 'text', page: 99 })).toMatch(/past the end/);
  expect(await refusal({ op: 'pdf_field_delete', page: 1, fieldIndex: 0, name: 'Nobody' })).toMatch(
    /No field has that page/,
  );
});
