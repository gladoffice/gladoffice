// SPDX-License-Identifier: Apache-2.0
// 1.500 typed into a field with a decimal comma (docs/spec/editors/pdf.md, Browser parity).
import '../engine/helpers/pdfium';
import { afterEach, expect, it } from 'vitest';
import { formScriptPdf } from '../engine/helpers/formScriptFixture';
import { formActions } from '@/app/forms/formActions';
import { documentStore } from '@/app/stores/documentStore';
import { PdfDocument } from '@/engine/pdfium/document';
import { readFields } from '@/engine/pdfium/forms';
import { applyPdfOps } from '@/headless/apply';

afterEach(() => documentStore.getState().close());

const form = () =>
  formScriptPdf([
    { name: 'comma', format: 'AFNumber_Format(2, 2, 0, 0, "", true);' },
    { name: 'point', format: 'AFNumber_Format(2, 0, 0, 0, "", true);' },
    { name: 'text' },
  ]);
const value = (doc: PdfDocument, index: number) => readFields(doc, 0)[index]!.value;

it('a full stop typed before three digits groups thousands in a field with a decimal comma', async () => {
  await documentStore.getState().openBytes({ name: 'form.pdf', bytes: form() });
  const typed = async (index: number, text: string) => {
    expect(await formActions.setValue(0, index, text)).toBe(true);
    return value(documentStore.getState().doc!, index);
  };
  expect(await typed(0, '1.500')).toBe('1500');
  expect(await typed(0, '-12.500 €')).toBe('-12500 €');
  for (const same of ['1.5', '0.500', '1.500,25', '1.234.567', '1500.250', '24.12.2026'])
    expect(await typed(0, same)).toBe(same);
  expect(await typed(1, '1.500')).toBe('1.500');
  expect(await typed(2, '1.500')).toBe('1.500');

  const bytes = form();
  const op = { op: 'pdf_fields_set', page: 1, fieldIndex: 0, name: 'comma', value: '1.500' };
  const result = await applyPdfOps(bytes, [op], { readFile: () => bytes });
  if (!result.ok) throw new Error(result.failure.error);
  const doc = await PdfDocument.open(result.bytes!);
  expect(value(doc, 0)).toBe('1500');
  doc.dispose();
});
