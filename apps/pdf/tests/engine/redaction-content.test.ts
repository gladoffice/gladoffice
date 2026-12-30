// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { applyRedactions, markAreaRedaction, markTextRedaction } from '@/engine/pdfium/redact';
import { createAnnotation, readAnnotations, ANNOT, addReply } from '@/engine/pdfium/annots';
import { createField, readFields, FIELD } from '@/engine/pdfium/forms';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { makeFixture } from './helpers/fixtures';
import { searchPage } from '@/engine/pdfium/textsel';
import { extractPageText } from '@/engine/pdfium/text';
import { encryptDocument, isEncrypted } from '@/engine/pdfium/security';
import { buildClassicPdf } from './text/pdfFixtures';
import { RawPdf } from '@/engine/text/pdfdoc/raw';

it('a redacted page is written whole once', async () => {
  const doc = await PdfDocument.open(await makeFixture('text'));
  markTextRedaction(doc, 0, searchPage(doc, 0, 'True')[0]!.rects);
  const kept = extractPageText(doc, 0).replace('True', '');
  // the pdfium module is shared by the documents of a test run
  const write = vi.spyOn(doc.m, 'FPDFPage_GenerateContent');
  try {
    expect((await applyRedactions(doc)).pictures).toEqual([]);
    // the first writes only what the mark touches
    expect(write).toHaveBeenCalledTimes(2);
  } finally {
    write.mockRestore();
  }
  const saved = await PdfDocument.open(doc.save());
  expect(extractPageText(saved, 0).replace(/\s/g, '')).toBe(kept.replace(/\s/g, ''));
  saved.dispose();
  doc.dispose();
});

describe('redaction of non-page content', () => {
  it('removes covered annotations and field values from saved bytes', async () => {
    let doc = await PdfDocument.open(await makeFixture('text'));
    const rect = { left: 40, bottom: 400, right: 200, top: 430 };
    createAnnotation(doc, 0, { subtype: ANNOT.TEXT, rect, contents: 'PRIVATE_NOTE_SECRET' });
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      rect,
      name: 'PRIVATE_FIELD_NAME',
      value: 'PRIVATE_FIELD_SECRET',
    });
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      rect: { ...rect, bottom: 200, top: 230 },
      name: 'public',
      value: 'KEEP_VALUE',
    });
    const original = doc.save();
    doc.dispose();
    doc = await PdfDocument.open(original);
    markAreaRedaction(doc, 0, { ...rect, top: 460 });
    await applyRedactions(doc);
    const saved = doc.save();
    const reopened = await PdfDocument.open(saved);
    expect(readAnnotations(reopened, 0).some((a) => a.contents.includes('PRIVATE'))).toBe(false);
    expect(readFields(reopened, 0).some((f) => f.value.includes('PRIVATE'))).toBe(false);
    expect(readFields(reopened, 0).find((f) => f.name === 'public')?.value).toBe('KEEP_VALUE');
    expect(toLatin1(saved)).not.toContain('PRIVATE_NOTE_SECRET');
    expect(toLatin1(saved)).not.toContain('PRIVATE_FIELD_SECRET');
    expect(toLatin1(saved)).not.toContain('PRIVATE_FIELD_NAME');
    // The field's old appearance stream must not survive as an orphan either.
    const raw = (await RawPdf.parse(saved))!;
    for (let n = 1; n <= raw.highestObjectNumber; n++) {
      const stream = await raw.streamData(n);
      if (stream) expect(toLatin1(stream)).not.toContain('PRIVATE_FIELD_SECRET');
    }
    reopened.dispose();
    doc.dispose();
  });

  it('removes matching text in remote comments and their nested replies', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    const parent = createAnnotation(doc, 0, {
      subtype: ANNOT.TEXT,
      rect: { left: 400, bottom: 400, right: 420, top: 420 },
      contents: 'A copy of True',
    });
    const reply = addReply(doc, 0, parent, 'PRIVATE_REPLY');
    addReply(doc, 0, reply, 'PRIVATE_NESTED_REPLY');
    createAnnotation(doc, 0, {
      subtype: ANNOT.TEXT,
      rect: { left: 400, bottom: 200, right: 420, top: 220 },
      contents: 'KEEP_COMMENT',
    });
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      rect: { left: 50, bottom: 300, right: 200, top: 330 },
      name: 'copy',
      value: 'True',
    });
    markTextRedaction(doc, 0, searchPage(doc, 0, 'True')[0]!.rects);
    await applyRedactions(doc);
    const bytes = doc.save();
    const reopened = await PdfDocument.open(bytes);
    expect(readAnnotations(reopened, 0).map((a) => a.contents)).toEqual(['KEEP_COMMENT']);
    expect(readFields(reopened, 0)).toHaveLength(0);
    expect(toLatin1(bytes)).not.toContain('PRIVATE');
    expect(extractPageText(reopened, 0)).not.toContain('True');
    reopened.dispose();
    doc.dispose();
  });

  it('removes all widgets of a shared field across pages, including its default value', async () => {
    const bytes = buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [5 0 R] >> >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>' },
        { num: 3, body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Annots [6 0 R] >>' },
        { num: 4, body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Annots [7 0 R] >>' },
        {
          num: 5,
          body: '<< /FT /Tx /T (PRIVATE_NAME) /V (PRIVATE_VALUE) /DV 8 0 R /Kids [6 0 R 7 0 R] >>',
        },
        {
          num: 6,
          body: '<< /Type /Annot /Subtype /Widget /Rect [50 400 200 430] /Parent 5 0 R >>',
        },
        {
          num: 7,
          body: '<< /Type /Annot /Subtype /Widget /Rect [50 400 200 430] /Parent 5 0 R >>',
        },
        { num: 8, body: '(PRIVATE_DEFAULT)' },
      ],
      1,
    );
    const doc = await PdfDocument.open(bytes);
    expect(readFields(doc, 1)[0]?.value).toBe('PRIVATE_VALUE');
    markAreaRedaction(doc, 0, { left: 50, bottom: 400, right: 200, top: 430 });
    await applyRedactions(doc);
    const saved = doc.save();
    const reopened = await PdfDocument.open(saved);
    expect(readFields(reopened, 0)).toHaveLength(0);
    expect(readFields(reopened, 1)).toHaveLength(0);
    expect(toLatin1(saved)).not.toContain('PRIVATE');
    reopened.dispose();
    doc.dispose();
  });

  it('removes the linked popup of a redacted annotation, though the popup lies outside the mark', async () => {
    const bytes = buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
        {
          num: 3,
          body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Annots [4 0 R 5 0 R 6 0 R 7 0 R] >>',
        },
        {
          num: 4,
          body: '<< /Type /Annot /Subtype /Text /Rect [50 400 70 420] /Contents (PRIVATE_NOTE) /Popup 5 0 R >>',
        },
        {
          num: 5,
          body: '<< /Type /Annot /Subtype /Popup /Rect [300 600 500 700] /Parent 4 0 R /T (PRIVATE_POPUP_TITLE) >>',
        },
        {
          num: 6,
          body: '<< /Type /Annot /Subtype /Text /Rect [50 100 70 120] /Contents (KEEP_NOTE) /Popup 7 0 R >>',
        },
        {
          num: 7,
          body: '<< /Type /Annot /Subtype /Popup /Rect [300 200 500 300] /Parent 6 0 R /T (KEEP_POPUP_TITLE) >>',
        },
      ],
      1,
    );
    const doc = await PdfDocument.open(bytes);
    markAreaRedaction(doc, 0, { left: 40, bottom: 390, right: 80, top: 430 });
    await applyRedactions(doc);
    const saved = doc.save();
    doc.dispose();
    const reopened = await PdfDocument.open(saved);
    try {
      const m = reopened.m;
      const page = reopened.page(0);
      const subtypes: number[] = [];
      for (let i = 0; i < m.FPDFPage_GetAnnotCount(page); i++) {
        const a = m.FPDFPage_GetAnnot(page, i);
        subtypes.push(m.FPDFAnnot_GetSubtype(a));
        m.FPDFPage_CloseAnnot(a);
      }
      expect(subtypes.sort()).toEqual([ANNOT.TEXT, ANNOT.POPUP].sort());
      expect(toLatin1(saved)).not.toContain('PRIVATE');
      expect(toLatin1(saved)).toContain('KEEP_POPUP_TITLE');
    } finally {
      reopened.dispose();
    }
  });

  it('uses individual quads, preserving annotations in the gap between them', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    createAnnotation(doc, 0, {
      subtype: ANNOT.SQUARE,
      rect: { left: 150, bottom: 400, right: 200, top: 450 },
      contents: 'KEEP_GAP',
    });
    markTextRedaction(doc, 0, [
      { left: 20, bottom: 400, right: 80, top: 450 },
      { left: 300, bottom: 400, right: 350, top: 450 },
    ]);
    await applyRedactions(doc);
    const reopened = await PdfDocument.open(doc.save());
    expect(readAnnotations(reopened, 0)[0]?.contents).toBe('KEEP_GAP');
    reopened.dispose();
    doc.dispose();
  });

  it('keeps encryption when rewriting and refuses to preserve pre-redaction revisions', async () => {
    let doc = await PdfDocument.open(await makeFixture('text'));
    encryptDocument(doc, { userPassword: 'open', ownerPassword: 'owner', permissions: -1 });
    const encrypted = doc.save();
    doc.dispose();
    doc = await PdfDocument.open(encrypted, 'owner');
    markTextRedaction(doc, 0, searchPage(doc, 0, 'True')[0]!.rects);
    await applyRedactions(doc);
    const saved = doc.save({ incremental: true });
    expect(Buffer.from(saved.subarray(0, encrypted.length)).equals(Buffer.from(encrypted))).toBe(
      false,
    );
    await expect(PdfDocument.open(saved)).rejects.toMatchObject({ code: 'NEEDS_PASSWORD' });
    const reopened = await PdfDocument.open(saved, 'open');
    expect(isEncrypted(reopened)).toBe(true);
    expect(extractPageText(reopened, 0)).toContain('Hello');
    expect(extractPageText(reopened, 0)).not.toContain('True');
    reopened.dispose();
    doc.dispose();
  });
});
