// SPDX-License-Identifier: Apache-2.0
// The bookmark, compress, replace-pages, polygon/callout and annotation move/resize/text ops
// without the editor
// (docs/spec/pdf-agent.md, Command line and MCP): each batch is checked by reopening its PDF.
import { readFileSync } from 'node:fs';
import { PDFDocument, PDFHexString, PDFName } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { applyPdfOps, type PdfApplyEnv } from '@/headless/apply';
import { ANNOT, readAnnotations } from '@/engine/pdfium/annots';
import { listBookmarks } from '@/app/ai/read-lists';
import { readBookmarks } from '@/engine/pdfium/bookmarks';
import { PdfDocument } from '@/engine/pdfium/document';
import { readMetadata, writeMetadata } from '@/engine/pdfium/metadata';
import { createImageObject, generateContent, insertObject } from '@/engine/pdfium/objects';
import { extractPageText } from '@/engine/pdfium/text';
import { makeFixture } from './helpers/fixtures';
import { numberedPages } from './helpers/page-tools';

const env: PdfApplyEnv = { readFile: readFileSync };

async function apply(bytes: Uint8Array | null, ops: unknown[], options: Partial<PdfApplyEnv> = {}) {
  const result = await applyPdfOps(bytes, ops, { ...env, ...options });
  if (!result.ok) throw new Error(JSON.stringify(result.failure));
  return result;
}

async function reopen<T>(bytes: Uint8Array, read: (doc: PdfDocument) => T): Promise<T> {
  const doc = await PdfDocument.open(bytes);
  try {
    return read(doc);
  } finally {
    doc.dispose();
  }
}

/** Two pages; page 1 holds an 800 px image drawn 1 in wide (800 dpi) and a title. */
async function imagePdf(): Promise<Uint8Array> {
  const doc = await PdfDocument.open(await numberedPages(2));
  try {
    const size = 800;
    const rgba = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      rgba[i * 4] = (i * 13) & 255;
      rgba[i * 4 + 1] = (i % size) & 255;
      rgba[i * 4 + 2] = (i * 7) & 255;
      rgba[i * 4 + 3] = 255;
    }
    insertObject(
      doc,
      0,
      createImageObject(doc, 0, { rgba, width: size, height: size }, 20, 200, 72, 72),
    );
    generateContent(doc, 0);
    writeMetadata(doc, { title: 'Quarterly report' });
    return doc.save();
  } finally {
    doc.dispose();
  }
}

describe('headless PDF file ops', () => {
  it('pdf apply moves, resizes and retypes annotations as the page and the comments panel do', async () => {
    const rect = { left: 100, bottom: 500, right: 300, top: 600 };
    const first = await apply(await makeFixture('text'), [
      { op: 'pdf_textbox_add', page: 1, rect, text: 'Draft' },
      { op: 'pdf_shape_add', page: 1, shape: 'rectangle', rect },
      { op: 'pdf_markup_add', pages: [1], query: 'One', type: 'highlight' },
    ]);
    const [box, square, mark] = await reopen(first.bytes!, (doc) => readAnnotations(doc, 0));
    const second = await apply(first.bytes!, [
      {
        op: 'pdf_annotation_update',
        page: 1,
        name: box!.name,
        contents: 'Checked',
        translate: { dx: 10, dy: -20 },
      },
      {
        op: 'pdf_annotation_update',
        page: 1,
        name: square!.name,
        rect: { left: 50, bottom: 50, right: 150, top: 120 },
      },
    ]);
    const after = await reopen(second.bytes!, (doc) => readAnnotations(doc, 0));
    const moved = after.find((a) => a.name === box!.name)!;
    expect(moved).toMatchObject({ subtype: ANNOT.FREETEXT, contents: 'Checked' });
    expect(moved.rect.left).toBeCloseTo(rect.left + 10, 0);
    expect(moved.rect.top).toBeCloseTo(rect.top - 20, 0);
    const resized = after.find((a) => a.name === square!.name)!.rect;
    expect([resized.left, resized.bottom, resized.right, resized.top]).toEqual([50, 50, 150, 120]);
    // text markup has no move; translate and rect together are refused
    for (const op of [
      { op: 'pdf_annotation_update', page: 1, name: mark!.name, translate: { dx: 1, dy: 1 } },
      {
        op: 'pdf_annotation_update',
        page: 1,
        name: square!.name,
        translate: { dx: 1, dy: 1 },
        rect,
      },
    ])
      expect(await applyPdfOps(second.bytes!, [op], env)).toMatchObject({ ok: false });
  });

  it('pdf apply draws polygons, polylines and callouts as the drawing tools do', async () => {
    const points = [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 150, y: 180 },
    ];
    const result = await apply(await makeFixture('text'), [
      { op: 'pdf_shape_add', page: 1, shape: 'polygon', points, fill: '#ffeb3b' },
      { op: 'pdf_shape_add', page: 1, shape: 'polyline', points: points.slice(0, 2) },
      {
        op: 'pdf_textbox_add',
        page: 1,
        rect: { left: 300, bottom: 500, right: 450, top: 540 },
        text: 'Look here',
        pointTo: { x: 250, y: 450 },
      },
    ]);
    const [polygon, polyline, callout] = await reopen(result.bytes!, (doc) =>
      readAnnotations(doc, 0),
    );
    expect(polygon).toMatchObject({
      subtype: ANNOT.POLYGON,
      interiorColor: { r: 0xff, g: 0xeb, b: 0x3b },
    });
    expect(polygon!.vertices).toHaveLength(3);
    expect(polyline).toMatchObject({ subtype: ANNOT.POLYLINE });
    expect(polyline!.vertices).toHaveLength(2);
    expect(callout).toMatchObject({ subtype: ANNOT.FREETEXT, contents: 'Look here' });
    for (const op of [
      { op: 'pdf_shape_add', page: 1, shape: 'polygon', points: points.slice(0, 2) },
      {
        op: 'pdf_shape_add',
        page: 1,
        shape: 'polyline',
        rect: { left: 0, bottom: 0, right: 9, top: 9 },
      },
    ])
      expect(await applyPdfOps(result.bytes!, [op], env)).toMatchObject({ ok: false });
  });

  it('pdf apply replaces the bookmark outline from the flat list pdf read gives', async () => {
    const result = await apply(await numberedPages(3), [
      {
        op: 'pdf_bookmarks_set',
        items: [
          { title: 'Intro', level: 1, page: 1 },
          { title: 'Detail', level: 2, page: 3 },
          { title: 'Site', level: 1, uri: 'https://example.com/' },
        ],
      },
    ]);
    expect(await reopen(result.bytes!, readBookmarks)).toMatchObject([
      { title: 'Intro', pageIndex: 0, children: [{ title: 'Detail', pageIndex: 2 }] },
      { title: 'Site', uri: 'https://example.com/' },
    ]);
    const cleared = await apply(result.bytes!, [{ op: 'pdf_bookmarks_set', items: [] }]);
    expect(await reopen(cleared.bytes!, readBookmarks)).toEqual([]);
    expect(
      await applyPdfOps(
        result.bytes!,
        [{ op: 'pdf_bookmarks_set', items: [{ title: 'Deep', level: 2, page: 1 }] }],
        env,
      ),
    ).toMatchObject({ ok: false, failure: { error: expect.stringMatching(/nested/) } });
  });

  it('a bookmark read, edited and set again keeps the vertical positions of the others', async () => {
    const result = await apply(await numberedPages(1), [
      {
        op: 'pdf_bookmarks_set',
        items: [
          { title: 'Top', level: 1, page: 1, y: 700 },
          { title: 'Lower', level: 1, page: 1, y: 300.5 },
        ],
      },
    ]);
    const items = await reopen(result.bytes!, listBookmarks);
    expect(items).toEqual([
      { title: 'Top', level: 1, page: 1, y: 700 },
      { title: 'Lower', level: 1, page: 1, y: 300.5 },
    ]);
    items[0]!.title = 'Renamed';
    const edited = await apply(result.bytes!, [{ op: 'pdf_bookmarks_set', items }]);
    expect(await reopen(edited.bytes!, listBookmarks)).toEqual([
      { title: 'Renamed', level: 1, page: 1, y: 700 },
      { title: 'Lower', level: 1, page: 1, y: 300.5 },
    ]);
  });

  it('a bookmark to a /FitH destination, as Word writes them, reads with its top', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    const [outlines, item] = [doc.context.nextRef(), doc.context.nextRef()];
    doc.context.assign(
      item,
      doc.context.obj({
        Title: PDFHexString.fromText('Section'),
        Parent: outlines,
        Dest: [page.ref, PDFName.of('FitH'), 312],
      }),
    );
    doc.context.assign(
      outlines,
      doc.context.obj({ Type: 'Outlines', First: item, Last: item, Count: 1 }),
    );
    doc.catalog.set(PDFName.of('Outlines'), outlines);
    expect(await reopen(await doc.save(), listBookmarks)).toEqual([
      { title: 'Section', level: 1, page: 1, y: 312 },
    ]);
  });

  it('pdf apply replaces pages with pages of another PDF file', async () => {
    const other = await numberedPages(3);
    const pageTexts = (doc: PdfDocument) =>
      Array.from({ length: doc.pageCount }, (_, page) => extractPageText(doc, page).trim());
    const [one, , three] = await reopen(other, pageTexts);
    const own = await numberedPages(2);
    const [first] = await reopen(own, pageTexts);
    const readFile = vi.fn(() => other);
    const result = await apply(
      own,
      [{ op: 'pdf_pages_replace', file: 'other.pdf', pages: [2], sourcePages: [3, 1] }],
      { readFile },
    );
    expect(readFile).toHaveBeenCalledWith('other.pdf');
    expect(await reopen(result.bytes!, pageTexts)).toEqual([first, three, one]);
    expect(
      await applyPdfOps(
        own,
        [{ op: 'pdf_pages_replace', file: 'other.pdf', pages: [1], sourcePages: [4] }],
        { readFile },
      ),
    ).toMatchObject({ ok: false, failure: { reason: 'out_of_range' } });
  });

  it('pdf apply compresses with the given JPEG encoder and keeps a PDF that would not shrink', async () => {
    const bytes = await imagePdf();
    // no JPEG from the encoder: the resampled pixels go in as they are, as in the app without a canvas
    const encodeJpeg = vi.fn(async () => null);
    const result = await apply(
      bytes,
      [{ op: 'pdf_compress', quality: 'medium', removeMetadata: true }],
      { encodeJpeg },
    );
    expect(encodeJpeg).toHaveBeenCalledWith(expect.any(Uint8Array), 150, 150, 75);
    expect(result.bytes!.length).toBeLessThan(bytes.length);
    expect(result.pageCount).toBe(2);
    expect(await reopen(result.bytes!, (doc) => readMetadata(doc).title)).toBe('');

    const plain = await numberedPages(2);
    const kept = await apply(plain, [{ op: 'pdf_compress', quality: 'high' }]);
    expect(kept.bytes).toBeNull();
    expect(kept.warnings).toMatchObject([{ code: 'not_smaller' }]);

    // several incremental saves: the rewrite alone is smaller than the file as stored
    let saved = plain;
    for (let i = 0; i < 4; i++) {
      const doc = await PdfDocument.open(saved);
      writeMetadata(doc, { title: `Draft ${i} `.repeat(200) });
      saved = doc.save({ incremental: true });
      doc.dispose();
    }
    const shrunk = await apply(saved, [{ op: 'pdf_compress', quality: 'high' }]);
    expect(shrunk.bytes!.length).toBeLessThan(saved.length);
    expect(shrunk.warnings).toEqual([]);
  });
});
