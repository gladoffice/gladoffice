// SPDX-License-Identifier: Apache-2.0
// `inspect` and `clean` of a PDF (docs/spec/pdf-agent.md, Command line and MCP: Hidden data):
// what clean removes is gone from the file's bytes, not only from what inspect reads.
import { describe, expect, it } from 'vitest';
import { PDFDocument as PdfLib, PDFHexString, PDFName, PDFString, StandardFonts } from 'pdf-lib';
import '../engine/helpers/pdfium';
import { recoverable, signed, withDoc } from './helpers/headless';
import { PdfDocument } from '@/engine/pdfium/document';
import { ANNOT, readAnnotations } from '@/engine/pdfium/annots';
import { writeMetadata } from '@/engine/pdfium/metadata';
import { listRedactions } from '@/engine/pdfium/redact';
import { extractPageText } from '@/engine/pdfium/text';
import { cleanPdfHiddenData, inspectPdfHiddenData } from '@/headless/hidden-data';

const SECRETS = [
  'SECRET-AUTHOR',
  'SECRET-XMP',
  'SECRET-NOTE',
  'SECRET-PAYLOAD',
  'SECRET-VALUE',
  'SECRET-DEFAULT',
];

/** A page with every kind of hidden data, as other programs write it (pdf-lib). */
async function hiddenDataPdf(): Promise<Uint8Array> {
  const pdf = await PdfLib.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([612, 792]);
  page.drawText('Private pay', { x: 72, y: 700, font, size: 12 });
  pdf.setAuthor('SECRET-AUTHOR');
  const ctx = pdf.context;
  const xmp = ctx.stream('<x:xmpmeta>SECRET-XMP</x:xmpmeta>', {
    Type: 'Metadata',
    Subtype: 'XML',
  });
  pdf.catalog.set(PDFName.of('Metadata'), ctx.register(xmp));
  // an embedded file in the name tree and in the catalog's /AF
  // base64: jsdom's Uint8Array is not the one pdf-lib checks against
  await pdf.attach(Buffer.from('SECRET-PAYLOAD').toString('base64'), 'data.csv', {
    mimeType: 'text/csv',
  });
  // a note with its popup, a Redact mark over the text and a textless square
  const note = ctx.obj({
    Type: 'Annot',
    Subtype: 'Text',
    Rect: [40, 300, 60, 320],
    Contents: PDFString.of('SECRET-NOTE'),
    T: PDFString.of('Ada'),
  });
  const noteRef = ctx.register(note);
  const popupRef = ctx.register(
    ctx.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [60, 300, 200, 400], Parent: noteRef }),
  );
  note.set(PDFName.of('Popup'), popupRef);
  page.node.addAnnot(noteRef);
  page.node.addAnnot(popupRef);
  page.node.addAnnot(
    ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Redact', Rect: [70, 695, 140, 715] })),
  );
  page.node.addAnnot(
    ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Square', Rect: [300, 300, 400, 400] })),
  );
  // a value, a text field holding "Off", and a default Reset form would put back
  const form = pdf.getForm();
  const salary = form.createTextField('Salary');
  salary.setText('SECRET-VALUE');
  salary.addToPage(page, { x: 72, y: 600, width: 200, height: 20 });
  salary.acroField.dict.set(PDFName.of('DV'), PDFHexString.fromText('SECRET-DEFAULT'));
  const code = form.createTextField('Code');
  code.setText('Off');
  code.addToPage(page, { x: 72, y: 560, width: 200, height: 20 });
  // no object streams: a replaced object stays readable in the raw bytes of its revision
  return pdf.save({ useObjectStreams: false });
}

describe('PDF clean', () => {
  it('inspect lists the hidden data and clean leaves none of it in the bytes', async () => {
    const source = await hiddenDataPdf();
    expect(await recoverable(source)).toContain('SECRET-PAYLOAD');
    const found = await inspectPdfHiddenData(source);
    expect(found).toEqual([
      expect.objectContaining({
        category: 'properties',
        items: expect.arrayContaining(['author: SECRET-AUTHOR', 'XMP metadata']),
      }),
      { category: 'comments', count: 1, items: ['page 1: Ada: SECRET-NOTE'] },
      {
        category: 'attachments',
        count: 2,
        items: ['data.csv (14 bytes)', 'associated files (/AF)'],
      },
      { category: 'form-data', count: 3, items: ['Salary', 'Code', 'default values (/DV)'] },
    ]);
    const cleaned = await cleanPdfHiddenData(source, [
      'properties',
      'comments',
      'attachments',
      'form-data',
    ]);
    const left = await recoverable(cleaned);
    for (const secret of SECRETS) expect(left, secret).not.toContain(secret);
    expect(await inspectPdfHiddenData(cleaned)).toEqual([]);
  });

  it('clean keeps Redact marks, textless drawings and the page text', async () => {
    const cleaned = await cleanPdfHiddenData(await hiddenDataPdf(), ['comments']);
    expect(await recoverable(cleaned)).not.toContain('SECRET-NOTE');
    await withDoc(cleaned, (doc) => {
      expect(listRedactions(doc)).toHaveLength(1);
      expect(readAnnotations(doc, 0, true).map((a) => a.subtype)).toEqual([
        ANNOT.REDACT,
        ANNOT.SQUARE,
        ANNOT.WIDGET,
        ANNOT.WIDGET,
      ]);
      expect(extractPageText(doc, 0)).toContain('Private pay');
    });
  });

  it('clean rewrites earlier revisions away, even when nothing is removed', async () => {
    const doc = await PdfDocument.open(await hiddenDataPdf());
    writeMetadata(doc, { author: '' });
    const revised = doc.save({ incremental: true });
    doc.dispose();
    expect(await recoverable(revised)).toContain('SECRET-AUTHOR');
    expect(await recoverable(await cleanPdfHiddenData(revised, []))).not.toContain('SECRET-AUTHOR');
  });

  it('clean refuses a signed PDF, whatever it removes', async () => {
    const source = await signed();
    await expect(cleanPdfHiddenData(source, ['properties'])).rejects.toThrow(/signed PDF/);
    await expect(cleanPdfHiddenData(source, [])).rejects.toThrow(/signed PDF/);
  });
});
