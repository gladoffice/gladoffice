// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  addReply,
  ANNOT,
  createAnnotation,
  deleteAnnotation,
  flattenPage,
  readAnnotations,
  updateAnnotation,
} from '@/engine/pdfium/annots';
import {
  searchPage,
  selectionRects,
  textRange,
  wordAt,
  charIndexAt,
} from '@/engine/pdfium/textsel';
import { extractPageText } from '@/engine/pdfium/text';
import { renderPage } from '@/engine/pdfium/render';
import { makeFixture } from './helpers/fixtures';
import { get, readCanonicalPdf, resolveValue } from '@/engine/pdfdoc/compact';
import { readText } from '@/engine/pdfdoc/stringSecurity';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { decodeFormContent } from '@/engine/text/pdfdoc/formContent';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';

async function reopen(doc: PdfDocument): Promise<PdfDocument> {
  const bytes = doc.save();
  doc.dispose();
  return PdfDocument.open(bytes);
}

describe('text selection and search', () => {
  it('whole word search keeps a combining mark with the preceding letter', async () => {
    const doc = await PdfDocument.open(
      buildClassicPdf(
        [
          { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
          { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
          {
            num: 3,
            body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F 5 0 R >> >> /Contents 4 0 R >>',
          },
          { num: 4, body: streamBody('', 'BT /F 14 Tf 50 600 Td (aXcat catX cat) Tj ET') },
          {
            num: 5,
            body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /ToUnicode 6 0 R >>',
          },
          { num: 6, body: streamBody('', '1 beginbfchar <58> <0650> endbfchar') },
        ],
        1,
      ),
    );
    expect(textRange(doc, 0, 0, 14)).toBe('aِcat catِ cat');
    expect(searchPage(doc, 0, 'cat', { wholeWord: true }).map((h) => h.start)).toEqual([11]);
    doc.dispose();
  });

  it('finds words, rects and text ranges', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    const hits = searchPage(doc, 0, 'One True', {});
    expect(hits).toHaveLength(1);
    expect(hits[0]!.count).toBe(8);
    expect(hits[0]!.rects.length).toBeGreaterThan(0);
    expect(textRange(doc, 0, hits[0]!.start, hits[0]!.count)).toBe('One True');
    const r = hits[0]!.rects[0]!;
    const idx = charIndexAt(doc, 0, (r.left + r.right) / 2, (r.top + r.bottom) / 2);
    expect(idx).toBeGreaterThanOrEqual(hits[0]!.start);
    const [ws, wc] = wordAt(doc, 0, idx);
    expect(textRange(doc, 0, ws, wc)).toMatch(/^(One|True)$/);
    expect(searchPage(doc, 0, 'one', { matchCase: true })).toHaveLength(0);
    expect(searchPage(doc, 0, 'Tru', { wholeWord: true })).toHaveLength(0);
    expect(selectionRects(doc, 0, 0, 5)).toHaveLength(1);
    doc.dispose();
  });
});

describe('annotations', () => {
  it('a text box in a PDF without a form leaves a form dictionary with its /Fields', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    const rect = { left: 100, bottom: 600, right: 300, top: 640 };
    createAnnotation(doc, 0, { subtype: ANNOT.FREETEXT, rect, contents: 'Hello', fontSize: 12 });
    const pdf = readCanonicalPdf(doc.save());
    doc.dispose();
    const root = resolveValue(pdf, get(pdf.trailer, 'Root'))!;
    const form = resolveValue(pdf, get(root, 'AcroForm'))!;
    expect(get(form, 'DR')).toBeDefined();
    expect(get(form, 'Fields')).toEqual({ kind: 'array', items: [] });
  });

  it('creates every supported subtype and reads it back after a save', async () => {
    let doc = await PdfDocument.open(await makeFixture('text'));
    const hit = searchPage(doc, 0, 'Hello')[0]!;
    createAnnotation(doc, 0, {
      subtype: ANNOT.HIGHLIGHT,
      quads: hit.rects,
      color: { r: 255, g: 255, b: 0 },
      author: 'Tom',
      contents: 'important',
    });
    createAnnotation(doc, 0, { subtype: ANNOT.UNDERLINE, quads: hit.rects });
    createAnnotation(doc, 0, {
      subtype: ANNOT.TEXT,
      rect: { left: 300, bottom: 600, right: 320, top: 620 },
      contents: 'A note',
      author: 'Tom',
    });
    createAnnotation(doc, 0, {
      subtype: ANNOT.FREETEXT,
      rect: { left: 72, bottom: 500, right: 300, top: 540 },
      fontSize: 14,
      contents: 'Text box',
      textColor: { r: 0, g: 0, b: 200 },
    });
    createAnnotation(doc, 0, {
      subtype: ANNOT.SQUARE,
      rect: { left: 72, bottom: 300, right: 200, top: 400 },
      color: { r: 255, g: 0, b: 0 },
      interiorColor: { r: 0, g: 0, b: 255 },
      strokeWidth: 3,
      opacity: 0.5,
    });
    createAnnotation(doc, 0, {
      subtype: ANNOT.CIRCLE,
      rect: { left: 250, bottom: 300, right: 350, top: 400 },
    });
    createAnnotation(doc, 0, {
      subtype: ANNOT.LINE,
      start: { x: 72, y: 250 },
      end: { x: 300, y: 250 },
      endings: [0, 5],
    });
    createAnnotation(doc, 0, {
      subtype: ANNOT.POLYGON,
      vertices: [
        { x: 400, y: 300 },
        { x: 500, y: 300 },
        { x: 450, y: 400 },
      ],
    });
    createAnnotation(doc, 0, {
      subtype: ANNOT.POLYLINE,
      vertices: [
        { x: 400, y: 200 },
        { x: 500, y: 220 },
        { x: 450, y: 260 },
      ],
    });
    createAnnotation(doc, 0, {
      subtype: ANNOT.INK,
      paths: [
        [
          { x: 72, y: 150 },
          { x: 120, y: 180 },
          { x: 160, y: 150 },
        ],
      ],
      color: { r: 0, g: 128, b: 0 },
      strokeWidth: 2,
    });
    createAnnotation(doc, 0, {
      subtype: ANNOT.STAMP,
      rect: { left: 350, bottom: 100, right: 550, top: 160 },
      text: 'APPROVED',
      stampColor: { r: 0, g: 140, b: 0 },
    });
    doc = await reopen(doc);
    const list = readAnnotations(doc, 0);
    expect(list.map((a) => a.subtype)).toEqual([9, 10, 1, 3, 5, 6, 4, 7, 8, 15, 13]);
    const hl = list[0]!;
    expect(hl.author).toBe('Tom');
    expect(hl.contents).toBe('important');
    expect(hl.color).toEqual({ r: 255, g: 255, b: 0 });
    expect(hl.quads).toHaveLength(hit.rects.length);
    expect(hl.name).toMatch(/^otp-/);
    expect(list[2]!.contents).toBe('A note');
    expect(list[2]!.iconName).toBe('Comment');
    expect(list[3]!.fontSize).toBe(14);
    const sq = list[4]!;
    expect(sq.interiorColor).toEqual({ r: 0, g: 0, b: 255 });
    expect(sq.strokeWidth).toBe(3);
    expect(sq.opacity).toBeCloseTo(0.5, 1);
    expect(list[6]!.line?.[1]).toEqual({ x: 300, y: 250 });
    expect(list[7]!.vertices).toHaveLength(3);
    expect(list[9]!.ink?.[0]).toHaveLength(3);
    expect(list[10]!.iconName).toBe('#APPROVED');
    for (const a of list) if (a.subtype !== ANNOT.TEXT) expect(a.hasAppearance).toBe(true);
    // Something visible was drawn where the square is (blue fill at 50%).
    const bmp = renderPage(doc, 0, { scale: 1 });
    const i = ((842 - 350) * bmp.width + 136) * 4;
    expect(bmp.data[i]!).toBeLessThan(250);
    doc.dispose();
  });

  it('updates, replies, deletes (with replies) and flattens', async () => {
    let doc = await PdfDocument.open(await makeFixture('blank'));
    const idx = createAnnotation(doc, 0, {
      subtype: ANNOT.SQUARE,
      rect: { left: 100, bottom: 100, right: 200, top: 200 },
      contents: 'first',
    });
    updateAnnotation(doc, 0, idx, {
      contents: 'second',
      color: { r: 0, g: 0, b: 0 },
      rect: { left: 110, bottom: 110, right: 210, top: 210 },
      opacity: 0.8,
    });
    const reply = addReply(doc, 0, idx, 'Looks good', 'Reviewer');
    doc = await reopen(doc);
    const list = readAnnotations(doc, 0);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ contents: 'second', color: { r: 0, g: 0, b: 0 } });
    expect(list[0]!.rect.left).toBeCloseTo(110, 0);
    expect(list[1]).toMatchObject({
      contents: 'Looks good',
      author: 'Reviewer',
      inReplyTo: list[0]!.name,
    });
    expect(reply).toBe(1);
    deleteAnnotation(doc, 0, 0);
    expect(readAnnotations(doc, 0)).toHaveLength(0);

    createAnnotation(doc, 0, {
      subtype: ANNOT.FREETEXT,
      rect: { left: 72, bottom: 700, right: 300, top: 740 },
      fontSize: 18,
      contents: 'Flattened text',
    });
    flattenPage(doc, 0);
    doc = await reopen(doc);
    expect(readAnnotations(doc, 0)).toHaveLength(0);
    expect(extractPageText(doc, 0)).toContain('Flattened text');
    doc.dispose();
  });
});

describe('image stamps', () => {
  it('creates a stamp from RGBA pixels that renders and survives a save', async () => {
    let doc = await PdfDocument.open(await makeFixture('blank'));
    const w = 40;
    const h = 20;
    const rgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      rgba[i * 4] = 20;
      rgba[i * 4 + 1] = 40;
      rgba[i * 4 + 2] = 200;
      rgba[i * 4 + 3] = 255;
    }
    createAnnotation(doc, 0, {
      subtype: ANNOT.STAMP,
      rect: { left: 100, bottom: 100, right: 300, top: 200 },
      image: { rgba, width: w, height: h },
    });
    doc = await reopen(doc);
    const list = readAnnotations(doc, 0);
    expect(list).toHaveLength(1);
    expect(list[0]!.subtype).toBe(ANNOT.STAMP);
    expect(list[0]!.hasAppearance).toBe(true);
    const bmp = renderPage(doc, 0, { scale: 1 });
    const i = ((842 - 150) * bmp.width + 200) * 4;
    expect(bmp.data[i + 2]!).toBeGreaterThan(150);
    expect(bmp.data[i]!).toBeLessThan(100);
    doc.dispose();
  });
});

describe('image stamps with transparency', () => {
  it('keeps transparent background and draws the opaque strokes', async () => {
    let doc = await PdfDocument.open(await makeFixture('blank'));
    const w = 40;
    const h = 20;
    const rgba = new Uint8Array(w * h * 4); // fully transparent
    for (let x = 0; x < w; x++) {
      const i = (10 * w + x) * 4; // one opaque blue row in the middle
      rgba[i] = 20;
      rgba[i + 1] = 40;
      rgba[i + 2] = 200;
      rgba[i + 3] = 255;
    }
    createAnnotation(doc, 0, {
      subtype: ANNOT.STAMP,
      rect: { left: 100, bottom: 100, right: 300, top: 200 },
      image: { rgba, width: w, height: h },
    });
    doc = await reopen(doc);
    const bmp = renderPage(doc, 0, { scale: 1 });
    const px = (x: number, y: number) => {
      const i = ((842 - y) * bmp.width + x) * 4;
      return [bmp.data[i]!, bmp.data[i + 1]!, bmp.data[i + 2]!];
    };
    expect(px(200, 148)[2]).toBeGreaterThan(150); // on the stroke row (y = 100 + 100 * (1 - 10.5/20))
    expect(px(200, 180)).toEqual([255, 255, 255]); // transparent area stays white
    doc.dispose();
  });
});

it.each(['Text', 'FreeText', 'Highlight', 'Line'])(
  'a changed %s note keeps its old words nowhere, also not in its formatted copy or its drawing',
  async (subtype) => {
    const look = 'BT /F1 12 Tf 2 5 Td (Old words) Tj ET';
    const bytes = buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 300 300] >>' },
        { num: 3, body: '<< /Type /Page /Parent 2 0 R /Annots [4 0 R] >>' },
        {
          num: 4,
          body: `<< /Type /Annot /Subtype /${subtype} /Contents (Old words) /RC 5 0 R /AP << /N 6 0 R >> /DA (/Helv 12 Tf 0 g) /L [20 20 90 90] /QuadPoints [20 90 90 90 20 20 90 20] /F 4 /Rect [20 20 90 90] >>`,
        },
        { num: 5, body: '(<body><p>Old words</p></body>)' },
        {
          num: 6,
          body: streamBody(
            '/Type /XObject /Subtype /Form /BBox [0 0 70 70] /Resources << /Font << /F1 7 0 R >> >>',
            look,
          ),
        },
        { num: 7, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
      ],
      1,
    );
    const doc = await PdfDocument.open(bytes);
    updateAnnotation(doc, 0, 0, { contents: 'New & <short>\ntext' });
    const saved = doc.save();
    doc.dispose();
    expect(toLatin1(bytes)).toContain('Old words');
    const pdf = readCanonicalPdf(saved);
    for (const num of pdf.numbers) {
      const object = pdf.object(num);
      expect(JSON.stringify(object.value)).not.toContain('Old words');
      if (object.stream) expect(decodeFormContent(pdf, object)).not.toContain('Old words');
    }
    const note = pdf.numbers.map((num) => pdf.object(num).value).find((value) => get(value, 'RC'));
    expect(readText(get(note!, 'RC')!)).toContain(
      '<p>New &amp; &lt;short&gt;</p><p>text</p></body>',
    );
  },
);
