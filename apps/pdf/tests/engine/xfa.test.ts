// SPDX-License-Identifier: Apache-2.0
import './helpers/pdfium';
import { expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { detectXfaForm } from '@/engine/pdfium/xfa';
import { xfaFixture } from './helpers/xfa';

it.each([
  ['full', 2, true],
  ['foreground', 3, true],
  ['acroform', 1, false],
  ['text', 0, false],
] as const)('PDFium detects %s form type %s with XFA=%s', async (kind, formType, expected) => {
  const doc = await PdfDocument.open(xfaFixture(kind));
  try {
    expect(doc.m.FPDF_GetFormType(doc.handle)).toBe(formType);
    expect(detectXfaForm(doc.m, doc.handle)).toBe(expected);
  } finally {
    doc.dispose();
  }
});

it('does not flag XFA when an older PDFium binding lacks the API', () => {
  expect(
    detectXfaForm(
      {
        FPDF_GetFormType() {
          throw new Error('absent');
        },
      },
      1,
    ),
  ).toBe(false);
});

it('interactive XFA fixture exposes a real AcroForm value that survives an edit', async () => {
  const { readFields, setFieldValue } = await import('@/engine/pdfium/forms');
  const doc = await PdfDocument.open(xfaFixture('foreground', true));
  expect(detectXfaForm(doc.m, doc.handle)).toBe(true);
  expect(readFields(doc, 0)[0]?.name).toBe('Name');
  setFieldValue(doc, 0, 0, 'Ada');
  const reopened = await PdfDocument.open(doc.save());
  expect(readFields(reopened, 0)[0]?.value).toBe('Ada');
  doc.dispose();
  reopened.dispose();
});
