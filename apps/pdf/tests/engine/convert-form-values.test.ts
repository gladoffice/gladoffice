// SPDX-License-Identifier: Apache-2.0
// A form's entries in Convert (docs/spec/conversions.md, What a PDF conversion loses).
import { expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import {
  convertPdfToDocx,
  convertPdfToPptx,
  convertPdfToXlsx,
  type PdfiumModule,
} from '@gladoffice/pdf2docx';
import { documentText, withShownFields } from '@/engine/convert';
import { PdfDocument } from '@/engine/pdfium/document';
import { createField, FIELD, FIELD_FLAG, readFields, setFieldValue } from '@/engine/pdfium/forms';
import { getPdfium } from '@/engine/pdfium/module';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';
import './helpers/pdfium';

const LABELS = ['Name', 'Country', 'Colours', 'Member', 'Paid by card', 'Secret', 'Note', 'Office'];
const row = (index: number) => 700 - index * 50;
const beside = (index: number) => ({
  left: 200,
  bottom: row(index) - 6,
  right: 340,
  top: row(index) + 16,
});
const mark = (index: number) => ({ ...beside(index), left: 48, right: 62, top: row(index) + 8 });

/** A filled form: each field beside the label of its row. */
async function filledForm(): Promise<Uint8Array> {
  const labels = LABELS.map((label, i) => `BT /F1 12 Tf 72 ${row(i)} Td (${label}) Tj ET`);
  const doc = await PdfDocument.open(
    buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
        {
          num: 3,
          body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
        },
        { num: 4, body: streamBody('', labels.join('\n')) },
        { num: 5, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
      ],
      1,
    ),
  );
  try {
    const text = { type: FIELD.TEXTFIELD, value: 'Ada Lovelace', flags: FIELD_FLAG.READONLY };
    createField(doc, 0, { ...text, rect: beside(0) });
    const options = ['Peru', 'China'];
    const country = createField(doc, 0, { type: FIELD.COMBOBOX, rect: beside(1), options });
    setFieldValue(doc, 0, country, 'China');
    const colours = ['Red', 'Blue', 'Green'];
    const rect = { ...beside(2), bottom: row(2) - 26 };
    const list = createField(doc, 0, { type: FIELD.LISTBOX, rect, options: colours });
    setFieldValue(doc, 0, list, 'Blue');
    createField(doc, 0, { type: FIELD.CHECKBOX, rect: mark(3), value: 'Yes' });
    createField(doc, 0, { type: FIELD.RADIOBUTTON, rect: mark(4), exportValue: 'Card' });
    const secret = { type: FIELD.TEXTFIELD, value: 'hunter2', flags: FIELD_FLAG.PASSWORD };
    createField(doc, 0, { ...secret, rect: beside(5) });
    const hidden = createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      value: 'internal',
      rect: beside(6),
    });
    const annot = doc.m.FPDFPage_GetAnnot(doc.page(0), hidden);
    doc.m.FPDFAnnot_SetFlags(annot, 2);
    doc.m.FPDFPage_CloseAnnot(annot);
    return doc.save();
  } finally {
    doc.dispose();
  }
}

it('To Text writes what a filled form shows beside its labels', async () => {
  const doc = await PdfDocument.open(await filledForm());
  try {
    expect(documentText(doc).trim().split(/\n+/)).toEqual([
      'Name Ada Lovelace',
      'Country China',
      'Colours Blue',
      '\u2612 Member',
      '\u25cb Paid by card',
      'Secret',
      'Note',
      'Office',
    ]);
  } finally {
    doc.dispose();
  }
});

it('Word, Excel and PowerPoint hold the chosen values of drop-downs and lists, and no hidden one', async () => {
  const pdf = await withShownFields(await filledForm());
  const pdfium = (await getPdfium()).pdfium as unknown as PdfiumModule;
  const files = {
    docx: (await convertPdfToDocx(pdf, { pdfium })).docx,
    pptx: (await convertPdfToPptx(pdf, { pdfium })).pptx,
    xlsx: (await convertPdfToXlsx(pdf, { pdfium })).xlsx,
  };
  for (const [target, bytes] of Object.entries(files)) {
    const text = Object.entries(unzipSync(bytes))
      .filter(([name]) => name.endsWith('.xml'))
      .map(([, part]) => strFromU8(part).replace(/<[^>]+>/g, ' '))
      .join(' ');
    for (const shown of ['Lovelace', 'China', 'Blue', '\u2612', '\u25cb'])
      expect(text, target).toContain(shown);
    for (const unseen of ['Peru', 'Green', 'hunter2', 'internal'])
      expect(text, target).not.toContain(unseen);
  }
});

it('a PDF without such fields goes to the converter as it is', async () => {
  const doc = await PdfDocument.open(await filledForm());
  for (const { index } of readFields(doc, 0).reverse())
    doc.m.FPDFPage_RemoveAnnot(doc.page(0), index);
  const plain = doc.save();
  doc.dispose();
  expect(await withShownFields(plain)).toBe(plain);
});
