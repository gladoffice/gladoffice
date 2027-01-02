// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { makeFixture } from './helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { applyRedactions, markTextRedaction } from '@/engine/pdfium/redact';
import { ANNOT, addReply, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { FIELD, createField, readFields } from '@/engine/pdfium/forms';
import { searchPage } from '@/engine/pdfium/textsel';
import { extractPageText, withTextPage } from '@/engine/pdfium/text';
import { readF64, withAlloc } from '@/engine/pdfium/memory';
import { createTextObjects, generateContent, insertObject } from '@/engine/pdfium/objects';
import { wholeWords } from '@/engine/pdfium/text-places';
import { applyPdfOps } from '@/headless/apply';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';
import type { Rect } from '@/engine/pdfium/links';

function characterQuads(doc: PdfDocument, phrase: string): Rect[] {
  const hit = searchPage(doc, 0, phrase)[0]!;
  expect(hit).toBeDefined();
  return withTextPage(doc, 0, (tp) =>
    withAlloc(doc.m, 32, (ptr) =>
      Array.from({ length: hit.count }, (_, offset) => {
        const index = hit.start + offset;
        const text = String.fromCodePoint(doc.m.FPDFText_GetUnicode(tp, index));
        if (!text.trim()) return null;
        expect(doc.m.FPDFText_GetCharBox(tp, index, ptr, ptr + 8, ptr + 16, ptr + 24)).toBeTruthy();
        return {
          left: readF64(doc.m, ptr),
          right: readF64(doc.m, ptr + 8),
          bottom: readF64(doc.m, ptr + 16),
          top: readF64(doc.m, ptr + 24),
        };
      }).filter((rect): rect is Rect => !!rect),
    ),
  );
}
function note(doc: PdfDocument, text: string, x = 300): number {
  return createAnnotation(doc, 0, {
    subtype: ANNOT.TEXT,
    rect: { left: x, bottom: 30, right: x + 20, top: 50 },
    contents: text,
  });
}
async function contents(doc: PdfDocument) {
  const reopened = await PdfDocument.open(doc.save());
  const result = readAnnotations(reopened, 0).map((item) => item.contents);
  reopened.dispose();
  return result;
}
it.each([false, true])(
  'character-quads remove only the exact sensitive phrase from comments and fields (explicit=%s)',
  async (explicit) => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    const parent = note(doc, 'A copy of True');
    addReply(doc, 0, parent, 'Private reply');
    note(doc, 'Keep this note', 350);
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      name: 'Sensitive',
      value: 'True',
      rect: { left: 50, bottom: 300, right: 200, top: 330 },
    });
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      name: 'Untouched',
      value: 'Keep this value',
      rect: { left: 50, bottom: 200, right: 200, top: 230 },
    });
    markTextRedaction(doc, 0, characterQuads(doc, 'True'));
    await applyRedactions(doc, explicit ? { phrases: ['True'] } : {});
    expect(await contents(doc)).toEqual(['Keep this note']);
    const reopened = await PdfDocument.open(doc.save());
    expect(readFields(reopened, 0)).toEqual([
      expect.objectContaining({ name: 'Untouched', value: 'Keep this value' }),
    ]);
    expect(extractPageText(reopened, 0)).not.toContain('True');
    reopened.dispose();
    doc.dispose();
  },
);
it('groups only geometrically selected whitespace into a complete phrase', async () => {
  const doc = await PdfDocument.open(await makeFixture('text'));
  note(doc, 'One True is selected');
  note(doc, 'One is an unrelated partial phrase', 350);
  markTextRedaction(doc, 0, searchPage(doc, 0, 'One True')[0]!.rects);
  await applyRedactions(doc);
  expect(await contents(doc)).toEqual(['One is an unrelated partial phrase']);
  doc.dispose();
});
it('keeps disconnected selected spans separate instead of leaking either sensitive word', async () => {
  const doc = await PdfDocument.open(await makeFixture('text'));
  note(doc, 'One');
  note(doc, 'Doc', 350);
  note(doc, 'True stays unrelated', 400);
  markTextRedaction(doc, 0, [...characterQuads(doc, 'One'), ...characterQuads(doc, 'Doc')]);
  await applyRedactions(doc);
  expect(await contents(doc)).toEqual(['True stays unrelated']);
  doc.dispose();
});
it('does not bridge unselected whitespace between separate character-quad groups', async () => {
  const doc = await PdfDocument.open(await makeFixture('text'));
  note(doc, 'One');
  note(doc, 'True', 350);
  note(doc, 'Keep this note', 400);
  markTextRedaction(doc, 0, [...characterQuads(doc, 'One'), ...characterQuads(doc, 'True')]);
  await applyRedactions(doc);
  expect(await contents(doc)).toEqual(['Keep this note']);
  doc.dispose();
});
it('uses full Unicode spans rather than matching every selected accented character separately', async () => {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  for (const object of createTextObjects(
    doc,
    'café résumé',
    { font: 'Helvetica', size: 24, color: { r: 0, g: 0, b: 0, a: 255 } },
    { x: 72, y: 700, anchor: 'left' },
  ))
    insertObject(doc, 0, object);
  generateContent(doc, 0);
  note(doc, 'café');
  note(doc, 'c and é are unrelated individually', 350);
  markTextRedaction(doc, 0, characterQuads(doc, 'café'));
  await applyRedactions(doc);
  expect(await contents(doc)).toEqual(['c and é are unrelated individually']);
  doc.dispose();
});
it('keeps a multi-codepoint ToUnicode ligature together without removing a partial-letter note', async () => {
  const cmap =
    '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Test def /CMapType 2 def 1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfchar <41> <00660069> endbfchar endcmap CMapName currentdict /CMap defineresource pop end end';
  const doc = await PdfDocument.open(
    buildClassicPdf(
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
        { num: 5, body: streamBody('', 'BT /F1 24 Tf 72 700 Td (A) Tj ET') },
        { num: 6, body: streamBody('', cmap) },
      ],
      1,
    ),
  );
  expect(extractPageText(doc, 0)).toBe('fi');
  note(doc, 'fi');
  note(doc, 'f is unrelated', 350);
  markTextRedaction(doc, 0, characterQuads(doc, 'fi'));
  await applyRedactions(doc);
  expect(await contents(doc)).toEqual(['f is unrelated']);
  doc.dispose();
});
it('preserves deliberate single-character scope and geometric annotation removal', async () => {
  const doc = await PdfDocument.open(await makeFixture('text'));
  note(doc, 'T');
  note(doc, 'Keep this note', 350);
  const quads = characterQuads(doc, 'T');
  createAnnotation(doc, 0, {
    subtype: ANNOT.SQUARE,
    rect: quads[0]!,
    contents: 'Geometrically covered',
  });
  markTextRedaction(doc, 0, quads);
  await applyRedactions(doc);
  expect(await contents(doc)).toEqual(['Keep this note']);
  doc.dispose();
});

it('a field or note goes only when it holds the marked words as whole words, and the answer names it', async () => {
  const doc = await PdfDocument.open(await makeFixture('text'));
  note(doc, 'Is this True?');
  note(doc, 'Truest of all', 350);
  for (const [i, [name, value]] of [
    ['Answer', 'It is True.'],
    ['Superlative', 'Truest'],
    ['A True name', 'True'],
  ].entries()) {
    const rect = { left: 50, bottom: 200 + i * 40, right: 200, top: 230 + i * 40 };
    createField(doc, 0, { type: FIELD.TEXTFIELD, name: name!, value, rect });
  }
  const bytes = doc.save();
  doc.dispose();
  const done = await applyPdfOps(bytes, [{ op: 'pdf_redact_text', page: 1, find: 'True' }], {
    readFile: () => bytes,
  });
  if (!done.ok) throw new Error(done.failure.error);
  const saved = await PdfDocument.open(done.bytes!);
  expect(await contents(saved)).toEqual(['Truest of all']);
  expect(readFields(saved, 0).map((field) => field.name)).toEqual(['Superlative']);
  saved.dispose();
  // the words in a name are not said
  expect(done.warnings).toContainEqual({
    code: 'redacted_fields_and_notes',
    message: expect.stringMatching(
      /marked words: notes on page 1, the form field "Answer", the form field "A … name"$/,
    ),
  });
});

it('a field named as the marked words is told as a field, not as the notes of its page', async () => {
  const doc = await PdfDocument.open(await makeFixture('text'));
  note(doc, 'Keep this note');
  const rect = { left: 50, bottom: 200, right: 200, top: 230 };
  createField(doc, 0, { type: FIELD.TEXTFIELD, name: 'True', value: 'True', rect });
  markTextRedaction(doc, 0, characterQuads(doc, 'True'));
  expect((await applyRedactions(doc, { phrases: ['True'] })).removed).toEqual(['…']);
  expect(await contents(doc)).toEqual(['Keep this note']);
  doc.dispose();
});

it('whole words end at letters and digits, but in a script without spaces anywhere', () => {
  const holds = (term: string, text: string) => wholeWords([term]).test(text);
  expect(['5', 'flat 5', '5.', '第5条', '(5)'].every((text) => holds('5', text))).toBe(true);
  expect(['1500.00', '15', 'A5', '5ème'].some((text) => holds('5', text))).toBe(false);
  expect(holds('Lee', 'Leeds')).toBe(false);
  expect(holds('بل', 'من قِبل')).toBe(false);
  expect(holds('สมชาย', 'พี่สมชายมา')).toBe(true);
  expect(holds('Müller', 'Frau Müller-Lüdenscheidt')).toBe(true);
  expect(holds('Иванов', 'Иванова')).toBe(false);
  expect(holds('王小明', '客户王小明先生')).toBe(true);
  expect(holds('김철수', '김철수는')).toBe(true);
  expect(holds('a.b (c)', 'see a.b (c)!')).toBe(true);
  expect(wholeWords([]).test('anything')).toBe(false);
});
