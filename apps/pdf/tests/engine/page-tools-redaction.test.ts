// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { makeFixture } from './helpers/fixtures';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { searchPage } from '@/engine/pdfium/textsel';
import { extractPageText } from '@/engine/pdfium/text';
import { ANNOT, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { applyRedactions, markAreaRedaction } from '@/engine/pdfium/redact';
import { createField, FIELD } from '@/engine/pdfium/forms';
import { renderPage } from '@/engine/pdfium/render';
import { encryptDocument, isEncrypted } from '@/engine/pdfium/security';
import { createSelfSignedId, signDocument, verifySignatures } from '@/engine/sign';
import { redactExactTexts } from '@/engine/pdfdoc/page-tools-redaction';

const redactExactText = (bytes: Uint8Array, index: number, find: string, password?: string) =>
  redactExactTexts(bytes, [{ index, find }], password);

async function withNotes(): Promise<Uint8Array> {
  const doc = await PdfDocument.open(await makeFixture('text'));
  createAnnotation(doc, 0, {
    subtype: ANNOT.TEXT,
    rect: { left: 350, bottom: 30, right: 370, top: 50 },
    contents: 'Keep this note',
    name: 'untouched-note',
  });
  const bytes = doc.save();
  doc.dispose();
  return bytes;
}

it('exact text redaction removes only the phrase from saved bytes', async () => {
  const bytes = await withNotes();
  const { bytes: output } = await redactExactText(bytes, 0, 'True');
  const doc = await PdfDocument.open(output);
  try {
    const text = extractPageText(doc, 0);
    expect(text).not.toContain('True');
    expect(text).toContain('Hello');
    expect(readAnnotations(doc, 0).map((note) => note.contents)).toContain('Keep this note');
  } finally {
    doc.dispose();
  }
});

it('exact text redaction keeps an encrypted source encrypted', async () => {
  const source = await PdfDocument.open(await withNotes());
  encryptDocument(source, { userPassword: 'user', ownerPassword: 'owner' });
  const encrypted = source.save();
  source.dispose();
  const doc = await PdfDocument.open(
    (await redactExactText(encrypted, 0, 'True', 'user')).bytes,
    'user',
  );
  try {
    expect(isEncrypted(doc)).toBe(true);
    expect(extractPageText(doc, 0)).not.toContain('True');
    expect(extractPageText(doc, 0)).toContain('Hello');
  } finally {
    doc.dispose();
  }
});

it('exact text redaction refuses missing text and pending manual marks', async () => {
  const bytes = await withNotes();
  await expect(redactExactText(bytes, 0, 'Absent')).rejects.toThrow(
    /"Absent" is not in the text of page 1/,
  );
  const doc = await PdfDocument.open(bytes);
  markAreaRedaction(doc, 0, { left: 10, bottom: 10, right: 20, top: 20 });
  const marked = doc.save();
  doc.dispose();
  await expect(redactExactText(marked, 0, 'True')).rejects.toThrow(/manual redaction marks/);
});

it('exact text redaction leaves a black box where the text was', async () => {
  const bytes = await withNotes();
  const before = await PdfDocument.open(bytes);
  const box = searchPage(before, 0, 'True')[0]!.rects[0]!;
  const height = before.pageInfo(0).height;
  before.dispose();
  const doc = await PdfDocument.open((await redactExactText(bytes, 0, 'True')).bytes);
  try {
    const bitmap = renderPage(doc, 0, { scale: 1 });
    const x = Math.round((box.left + box.right) / 2);
    const y = Math.round(height - (box.bottom + box.top) / 2);
    const i = (y * bitmap.width + x) * 4;
    expect([...bitmap.data.slice(i, i + 3)]).toEqual([0, 0, 0]);
  } finally {
    doc.dispose();
  }
});

it('two nearby area redactions keep the unselected gap between them', async () => {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  try {
    markAreaRedaction(doc, 0, { left: 100, bottom: 390, right: 150, top: 430 });
    markAreaRedaction(doc, 0, { left: 170, bottom: 390, right: 220, top: 430 });
    expect((await applyRedactions(doc, { rasterizePages: true })).pages).toHaveLength(1);
    const bitmap = renderPage(doc, 0, { scale: 1 });
    const pixel = (x: number, y: number) => {
      const i = ((842 - y) * bitmap.width + x) * 4;
      return [...bitmap.data.slice(i, i + 3)];
    };
    expect(pixel(125, 410)).toEqual([0, 0, 0]);
    expect(pixel(195, 410)).toEqual([0, 0, 0]);
    expect(pixel(160, 410)).toEqual([255, 255, 255]);
  } finally {
    doc.dispose();
  }
});

it('exact text redaction names a phrase it cannot find, and a form field that holds it', async () => {
  const doc = await PdfDocument.open(await withNotes());
  createField(doc, 0, {
    type: FIELD.TEXTFIELD,
    rect: { left: 40, bottom: 200, right: 240, top: 230 },
    name: 'Email',
    value: 'office@example.com',
  });
  const bytes = doc.save();
  doc.dispose();
  await expect(redactExactText(bytes, 0, 'office@example.com')).rejects.toThrow(
    /"office@example\.com" is in the value of the form field "Email" on page 1.*pdf_fields_flatten.*pdf_redact_area/,
  );
});

it('exact text redaction refuses a signed source and keeps its signature', async () => {
  const { id } = await createSelfSignedId({ name: 'Redaction Test', password: 'test', days: 1 });
  const signedBytes = await signDocument(await makeFixture('text'), { id, pageIndex: 0 });
  const before = signedBytes.slice();
  await expect(redactExactText(signedBytes, 0, 'True')).rejects.toThrow(/signed PDF/);
  expect(signedBytes).toEqual(before);
  const signed = await PdfDocument.open(signedBytes);
  expect(verifySignatures(signed, signedBytes)[0]?.intact).toBe(true);
  signed.dispose();
});

it.each(['f', 'fi'])(
  'exact text redaction of ligature scope %s never changes unselected characters or their geometry',
  async (text) => {
    const cmap =
      '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Test def /CMapType 2 def 1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfchar <41> <00660069> endbfchar endcmap CMapName currentdict /CMap defineresource pop end end';
    const bytes = buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
        {
          num: 3,
          body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
        },
        {
          num: 4,
          body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /ToUnicode 6 0 R >>',
        },
        { num: 5, body: streamBody('', 'BT /F1 24 Tf 72 700 Td (AB) Tj ET') },
        { num: 6, body: streamBody('', cmap) },
      ],
      1,
    );
    const source = await PdfDocument.open(bytes);
    const beforeGeometry = searchPage(source, 0, 'B')[0]!.rects;
    source.dispose();
    if (text === 'f') {
      await expect(redactExactText(bytes, 0, text)).rejects.toThrow();
      return;
    }
    const reopened = await PdfDocument.open((await redactExactText(bytes, 0, text)).bytes);
    expect(extractPageText(reopened, 0)).toBe('B');
    expect(searchPage(reopened, 0, 'B')[0]!.rects).toEqual(beforeGeometry);
    reopened.dispose();
  },
);
