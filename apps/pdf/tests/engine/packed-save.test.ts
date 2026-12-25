// SPDX-License-Identifier: Apache-2.0
// A save packs a file's objects again when the file had them packed (docs/spec/editors/pdf.md).
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { ANNOT, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { compressDocument } from '@/engine/pdfium/compress';
import { PdfDocument } from '@/engine/pdfium/document';
import { allFields, createField, FIELD } from '@/engine/pdfium/forms';
import { clearMetadata } from '@/engine/pdfium/metadata';
import { extractPages } from '@/engine/pdfium/pages';
import { applyRedactions, markAreaRedaction } from '@/engine/pdfium/redact';
import { extractPageText } from '@/engine/pdfium/text';
import { fieldSnapshot } from '@/engine/pdfium/visual-signatures';
import { encryptDocument } from '@/engine/pdfium/security';
import { rewriteCanonicalPdf } from '@/engine/pdfdoc/compact';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { RawPdf } from '@/engine/text/pdfdoc/raw';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';

const PACKED = new Uint8Array(readFileSync('tests/fixtures/stirling/many-pages-sample.pdf'));
const isPacked = (bytes: Uint8Array) => /\/ObjStm\b/.test(toLatin1(bytes));

function addNote(doc: PdfDocument) {
  createAnnotation(doc, 0, {
    subtype: ANNOT.TEXT,
    rect: { left: 50, bottom: 50, right: 70, top: 70 },
    contents: 'A note',
  });
}

async function pagesAndNote(bytes: Uint8Array) {
  const doc = await PdfDocument.open(bytes);
  try {
    const pages = Array.from({ length: doc.pageCount }, (_, i) => extractPageText(doc, i));
    return { pages, note: readAnnotations(doc, 0).map(({ contents }) => contents) };
  } finally {
    doc.dispose();
  }
}

it('a save packs the objects again of a file that had them packed', async () => {
  const doc = await PdfDocument.open(PACKED);
  try {
    addNote(doc);
    const saved = doc.save();
    expect(isPacked(saved)).toBe(true);
    // the same file with every object in the open is more than twice as long
    expect(saved.length).toBeLessThan(PACKED.length * 1.1);
    const before = await pagesAndNote(PACKED);
    expect(await pagesAndNote(saved)).toEqual({ pages: before.pages, note: ['A note'] });
    const raw = (await RawPdf.parse(saved))!;
    expect(raw.pageNumbers()).toHaveLength(doc.pageCount);

    // saved again, it stays as it is
    const again = await PdfDocument.open(saved);
    expect(again.save().length).toBeLessThan(saved.length * 1.02);
    again.dispose();
  } finally {
    doc.dispose();
  }
});

it('a file with its objects in the open keeps them so', async () => {
  const doc = await PdfDocument.open(
    new Uint8Array(readFileSync('tests/fixtures/stirling/cropbox-control.pdf')),
  );
  addNote(doc);
  expect(isPacked(doc.save())).toBe(false);
  doc.dispose();
});

it('a packed file that is saved protected has its objects in the open', async () => {
  const doc = await PdfDocument.open(PACKED);
  addNote(doc);
  encryptDocument(doc, { userPassword: 'u', ownerPassword: 'o', permissions: -1 });
  const saved = doc.save();
  expect(isPacked(saved)).toBe(false);
  const back = await PdfDocument.open(saved, 'u');
  expect(readAnnotations(back, 0)).toHaveLength(1);
  back.dispose();
  doc.dispose();
});

it('the fields of a packed file can still be read from what a save would write', async () => {
  const doc = await PdfDocument.open(PACKED);
  expect(fieldSnapshot(doc).numbers.length).toBeGreaterThan(doc.pageCount);
  doc.dispose();
});

it.each<[string, (doc: PdfDocument) => Promise<unknown>]>([
  [
    'an area is redacted',
    (doc) => {
      markAreaRedaction(doc, 0, { left: 60, right: 300, bottom: 600, top: 780 });
      return applyRedactions(doc);
    },
  ],
  ['it is compressed', (doc) => compressDocument(doc, { maxDpi: 150 })],
  [
    'a page is extracted with its field',
    async (doc) => {
      const page = await PdfDocument.open(await extractPages(doc, [0]));
      expect(allFields(page).map(({ field }) => field.name)).toEqual(['one']);
      page.dispose();
    },
  ],
])('a packed file whose metadata was removed can be read again: %s', async (_, change) => {
  const first = await PdfDocument.open(PACKED);
  createField(first, 0, {
    type: FIELD.TEXTFIELD,
    name: 'one',
    rect: { left: 50, right: 150, bottom: 50, top: 70 },
  });
  const doc = await PdfDocument.open(first.save());
  first.dispose();
  clearMetadata(doc);
  await change(doc);
  expect(isPacked(doc.save())).toBe(true);
  doc.dispose();
});

it('a packed rewrite keeps streams, their lengths and later generations out of the packs', async () => {
  const data = 'BT ET';
  const bytes = buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
      { num: 3, body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 9 9] /Contents 6 0 R >>' },
      { num: 6, body: streamBody('', data).replace(`/Length ${data.length}`, '/Length 9 0 R') },
      { num: 9, body: String(data.length) },
    ],
    1,
  );
  const saved = rewriteCanonicalPdf(bytes, { packed: true });
  const text = toLatin1(saved);
  expect(text).toContain(`6 0 obj\n<</Length ${data.length}>>\nstream\n${data}`);
  expect(text).not.toContain('3 0 obj');
  const raw = (await RawPdf.parse(saved))!;
  expect(raw.pageNumbers()).toEqual([3]);
  expect(raw.objectBody(9)).toBeNull();
});
