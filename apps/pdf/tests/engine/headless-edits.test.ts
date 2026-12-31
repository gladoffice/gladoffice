// SPDX-License-Identifier: Apache-2.0
// The annotation, signature, page-tool, decoration and new-PDF ops without the editor
// (docs/spec/pdf-agent.md, Command line and MCP): each batch is checked by reopening its PDF.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { applyPdfOps, type PdfApplyEnv } from '@/headless/apply';
import { ANNOT, readAnnotations } from '@/engine/pdfium/annots';
import { readBookmarks, writeBookmarks } from '@/engine/pdfium/bookmarks';
import { readDecorationGroups } from '@/engine/pdfium/decoration-groups';
import { PdfDocument } from '@/engine/pdfium/document';
import { readLinks } from '@/engine/pdfium/links';
import { getPageBoxes } from '@/engine/pdfium/pages';
import { extractPageText } from '@/engine/pdfium/text';
import { setFallbackFontSource } from '@/engine/text/config';
import {
  ALL_PERMISSIONS,
  encryptDocument,
  PERMISSION,
  userPermissions,
} from '@/engine/pdfium/security';
import { pdfDocumentText, pdfPagePixels } from '@/headless/convert';
import { makeFixture } from './helpers/fixtures';
import { numberedPages } from './helpers/page-tools';

const env: PdfApplyEnv = {
  readFile: readFileSync,
  fileName: 'report.pdf',
  // a 4 × 2 red picture
  readPicture: async () => ({ rgba: new Uint8Array(32).fill(200), width: 4, height: 2 }),
};

async function apply(bytes: Uint8Array | null, ops: unknown[]) {
  const result = await applyPdfOps(bytes, ops, env);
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

const rect = { left: 100, bottom: 500, right: 300, top: 600 };

describe('headless PDF edits', () => {
  beforeAll(() => {
    setFallbackFontSource({
      bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
    });
  });

  it('pdf apply adds, changes and removes annotations as the PDF assistant does', async () => {
    const first = await apply(await makeFixture('text'), [
      { op: 'pdf_markup_add', pages: [1], query: 'One', type: 'highlight', note: 'check' },
      { op: 'pdf_shape_add', page: 1, shape: 'rectangle', rect, color: '#1565c0', width: 3 },
      {
        op: 'pdf_shape_add',
        page: 1,
        shape: 'arrow',
        start: { x: 50, y: 50 },
        end: { x: 90, y: 90 },
      },
      { op: 'pdf_textbox_add', page: 1, rect, text: 'Checked', fontSize: 14 },
      { op: 'pdf_stamp_add', page: 1, rect, text: 'APPROVED' },
      {
        op: 'pdf_notes_add',
        page: 1,
        rect: { left: 500, bottom: 700, right: 520, top: 720 },
        contents: 'Why?',
      },
      { op: 'pdf_link_add', page: 1, rect, url: 'https://example.com' },
    ]);
    const added = await reopen(first.bytes!, (doc) => readAnnotations(doc, 0));
    expect(added.map((a) => a.subtype)).toEqual([
      ANNOT.HIGHLIGHT,
      ANNOT.SQUARE,
      ANNOT.LINE,
      ANNOT.FREETEXT,
      ANNOT.STAMP,
      ANNOT.TEXT,
    ]);
    expect(added[0]).toMatchObject({ contents: 'check', author: 'AI' });
    expect(added[1]).toMatchObject({ color: { r: 0x15, g: 0x65, b: 0xc0 }, strokeWidth: 3 });
    expect(added[3]).toMatchObject({ contents: 'Checked', fontSize: 14 });
    expect(await reopen(first.bytes!, (doc) => readLinks(doc, 0))).toMatchObject([
      { uri: 'https://example.com' },
    ]);
    const note = added[5]!.name;
    const square = added[1]!.name;
    const textbox = added[3]!.name;
    const second = await apply(first.bytes!, [
      { op: 'pdf_notes_reply', page: 1, name: note, contents: 'Because.' },
      { op: 'pdf_annotation_update', page: 1, name: square, fill: '#ffeb3b', opacity: 50 },
      { op: 'pdf_annotation_remove', page: 1, name: textbox },
    ]);
    const after = await reopen(second.bytes!, (doc) => readAnnotations(doc, 0));
    expect(after.find((a) => a.name === textbox)).toBeUndefined();
    expect(after.find((a) => a.name === square)).toMatchObject({
      interiorColor: { r: 0xff, g: 0xeb, b: 0x3b },
      // stored as an 8-bit alpha
      opacity: expect.closeTo(0.5, 2),
    });
    expect(after.find((a) => a.inReplyTo === note)).toMatchObject({ contents: 'Because.' });
    // a refusal names its op
    expect(
      await applyPdfOps(
        second.bytes!,
        [{ op: 'pdf_annotation_remove', page: 1, name: 'none' }],
        env,
      ),
    ).toMatchObject({ ok: false, failure: { index: 0, error: expect.stringMatching(/missing/) } });
    expect(
      await applyPdfOps(
        second.bytes!,
        [{ op: 'pdf_notes_add', page: 9, rect, contents: 'x' }],
        env,
      ),
    ).toMatchObject({ ok: false, failure: { reason: 'out_of_range' } });
  });

  it('pdf apply places a signature picture from a file in proportion', async () => {
    const { bytes } = await apply(await makeFixture('text'), [
      {
        op: 'pdf_signature_place',
        file: 'sign.png',
        page: 1,
        rect: { left: 0, bottom: 0, right: 200, top: 200 },
      },
    ]);
    const [stamp] = await reopen(bytes!, (doc) => readAnnotations(doc, 0));
    expect(stamp).toMatchObject({ subtype: ANNOT.STAMP, hasAppearance: true });
    // 4 × 2 fitted into 200 × 200: 200 wide, 100 high, centred
    expect(stamp!.rect).toMatchObject({ left: 0, right: 200, bottom: 50, top: 150 });
  });

  it('pdf apply inserts, duplicates, reverses, resizes and crops pages and writes N-up and grid files', async () => {
    const result = await apply(await makeFixture('two-pages'), [
      { op: 'pdf_pages_insert_blank', beforePage: 3, count: 1, paper: { width: 300, height: 400 } },
      { op: 'pdf_pages_duplicate', pages: [1] },
      { op: 'pdf_pages_reverse' },
      { op: 'pdf_pages_crop', pages: [1], top: 50, left: 20 },
      { op: 'pdf_pages_nup', perSheet: 2, direction: 'horizontal', separator: false },
      { op: 'pdf_pages_split_grid', count: 4 },
      { op: 'pdf_pages_resize', paper: { width: 612, height: 792 } },
    ]);
    expect(result.pageCount).toBe(4);
    const sizes = await reopen(result.bytes!, (doc) =>
      doc.allPageInfos().map(({ width, height }) => [Math.round(width), Math.round(height)]),
    );
    expect(sizes).toEqual(Array(4).fill([612, 792]));
    expect(result.outputs.map((o) => [o.suffix, o.pages.length])).toEqual([
      ['-nup', 4],
      ['-grid', 4],
    ]);
    const [nup, grid] = await Promise.all(
      result.outputs.map((o) => reopen(o.bytes, (doc) => doc.pageCount)),
    );
    expect([nup, grid]).toEqual([2, 16]);
    // the crop came before the resize: the cropped page is the blank 300 × 400 one, reversed to page 1
    const cropped = await apply(await makeFixture('two-pages'), [
      { op: 'pdf_pages_crop', pages: [1], top: 42, left: 15 },
    ]);
    const { crop, media } = await reopen(cropped.bytes!, (doc) => getPageBoxes(doc, 0));
    expect([crop.left - media.left, media.top - crop.top]).toEqual([15, 42]);
  });

  it('pdf apply adds and removes decorations with the in-app ops', async () => {
    const result = await apply(await makeFixture('two-pages'), [
      { op: 'pdf_watermark_add', text: 'DRAFT', pages: [1] },
      {
        op: 'pdf_header_footer_add',
        pages: [1, 2],
        header: '{file}',
        footer: '',
        margin: 30,
        size: 9,
      },
      { op: 'pdf_page_numbers_add', format: 'Page {page} of {total}', position: 'top-right' },
      { op: 'pdf_bates_add', pages: [1, 2], prefix: 'ACME-', start: 7, digits: 4 },
      { op: 'pdf_background_add', pages: [2], color: '#fff8e1' },
    ]);
    const texts = await reopen(result.bytes!, (doc) => [0, 1].map((i) => extractPageText(doc, i)));
    expect(texts[0]).toMatch(/DRAFT/);
    expect(texts[0]).toMatch(/report\.pdf/);
    expect(texts[1]).toMatch(/Page 2 of 2/);
    expect(texts[1]).toMatch(/ACME-0008/);
    const groups = await reopen(result.bytes!, (doc) => readDecorationGroups(doc));
    const watermark = groups.find((group) => group.kind === 'watermark')!;
    const removed = await apply(result.bytes!, [
      { op: 'pdf_decoration_remove', groupId: watermark.id },
    ]);
    expect(await reopen(removed.bytes!, (doc) => extractPageText(doc, 0))).not.toMatch(/DRAFT/);
  });

  it('pdf apply puts a picture watermark on the pages, and takes a text or a picture', async () => {
    const readPicture = async () => ({ rgba: new Uint8Array(16).fill(255), width: 2, height: 2 });
    const run = async (op: object) =>
      applyPdfOps(await makeFixture('two-pages'), [{ op: 'pdf_watermark_add', ...op }], {
        ...env,
        readPicture,
      });
    const made = await run({ file: 'logo.png', position: 'top-right', rotation: 0, scale: 10 });
    const groups = await reopen(made.ok ? made.bytes! : new Uint8Array(), readDecorationGroups);
    expect(groups).toMatchObject([{ kind: 'watermark' }]);
    for (const op of [{}, { text: 'DRAFT', file: 'logo.png' }])
      expect(await run(op)).toMatchObject({
        ok: false,
        failure: { error: 'Give a text or a picture, one of them.' },
      });
  });

  it('pdf apply inserts pages with their bookmarks, under the name of their file', async () => {
    const leaf = { title: 'Two', pageIndex: 1, y: 400, children: [] };
    const doc = await PdfDocument.open(await makeFixture('two-pages'));
    writeBookmarks(doc, [leaf]);
    const more = doc.save();
    doc.dispose();
    const made = await applyPdfOps(
      await makeFixture('text'),
      [{ op: 'pdf_pages_insert_file', file: 'some/more.pdf', after: 1 }],
      { ...env, readFile: () => more },
    );
    expect(await reopen(made.ok ? made.bytes! : more, readBookmarks)).toMatchObject([
      { title: 'more', pageIndex: 1, children: [{ ...leaf, pageIndex: 2 }] },
    ]);
  });

  it('pdf apply makes a new PDF from nothing, starting with blank pages', async () => {
    const made = await apply(null, [
      { op: 'pdf_pages_insert_blank', beforePage: 1, count: 2, paper: { width: 595, height: 842 } },
      { op: 'pdf_page_numbers_add' },
    ]);
    expect(made.pageCount).toBe(2);
    expect(await reopen(made.bytes!, (doc) => extractPageText(doc, 1))).toMatch(/2/);
    for (const ops of [[{ op: 'pdf_page_numbers_add' }], [{ op: 'pdf_metadata_set', title: 'x' }]])
      expect(await applyPdfOps(null, ops, env)).toMatchObject({
        ok: false,
        failure: { index: 0, error: expect.stringMatching(/no pages yet/) },
      });
  });

  it('pdf apply and the headless exports keep to what the PDF allows without its owner password', async () => {
    const restricted = async (denied: number) => {
      const doc = await PdfDocument.open(await makeFixture('two-pages'));
      encryptDocument(doc, {
        userPassword: 'user',
        ownerPassword: 'owner',
        permissions: ALL_PERMISSIONS & ~denied,
      });
      const bytes = doc.save();
      doc.dispose();
      return bytes;
    };
    const user = { ...env, password: 'user' };
    const noModify = await restricted(PERMISSION.MODIFY | PERMISSION.ASSEMBLE);
    for (const op of [
      { op: 'pdf_pages_insert_blank', beforePage: 1, count: 1, paper: { width: 300, height: 400 } },
      { op: 'pdf_pages_rotate', pages: [1], quarterTurns: 1 },
      { op: 'pdf_pages_insert_file', file: 'x.pdf', after: 0 },
    ])
      expect(await applyPdfOps(noModify, [op], user), op.op).toMatchObject({
        ok: false,
        failure: {
          error: expect.stringMatching(/does not allow turning, adding, deleting or moving/),
        },
      });
    const noCopy = await restricted(PERMISSION.COPY);
    for (const op of [
      { op: 'pdf_pages_nup', perSheet: 2, direction: 'horizontal', separator: false },
      { op: 'pdf_pages_extract', pages: [1] },
    ])
      expect(await applyPdfOps(noCopy, [op], user), op.op).toMatchObject({
        ok: false,
        failure: { error: expect.stringMatching(/does not allow copying/) },
      });
    await expect(pdfDocumentText(noCopy, 'user')).rejects.toThrow(/do not allow copying/);
    await expect(pdfPagePixels(noCopy, 72, () => {}, { password: 'user' })).rejects.toThrow(
      /do not allow copying/,
    );
    // the owner password unlocks them
    expect(
      await applyPdfOps(
        noCopy,
        [{ op: 'pdf_pages_nup', perSheet: 2, direction: 'horizontal', separator: false }],
        { ...env, password: 'owner' },
      ),
    ).toMatchObject({ ok: true });
    // pages of another PDF that opens without a password but does not allow copying
    const doc = await PdfDocument.open(await makeFixture('two-pages'));
    encryptDocument(doc, {
      userPassword: '',
      ownerPassword: 'owner',
      permissions: ALL_PERMISSIONS & ~PERMISSION.COPY,
    });
    const source = doc.save();
    doc.dispose();
    expect(
      await applyPdfOps(
        await makeFixture('text'),
        [{ op: 'pdf_pages_insert_file', file: 'locked.pdf', after: 1 }],
        { ...env, readFile: () => source },
      ),
    ).toMatchObject({
      ok: false,
      failure: { error: expect.stringMatching(/locked\.pdf: .*do not allow copying/) },
    });
  });

  it('an assemble-only PDF takes page moves and refuses text edits', async () => {
    const source = await PdfDocument.open(await numberedPages(3));
    encryptDocument(source, {
      userPassword: '',
      ownerPassword: 'owner',
      permissions: PERMISSION.ASSEMBLE,
    });
    const bytes = source.save();
    source.dispose();
    const files = { ...env, readFile: () => other };
    const other = await numberedPages(1);
    const result = await applyPdfOps(
      bytes,
      [
        { op: 'pdf_pages_reorder', order: [3, 1, 2] },
        { op: 'pdf_pages_reverse' },
        { op: 'pdf_pages_rotate', pages: [1], quarterTurns: 1 },
        { op: 'pdf_pages_delete', pages: [2] },
        { op: 'pdf_pages_duplicate', pages: [1] },
        { op: 'pdf_pages_replace', file: 'x.pdf', pages: [2] },
        { op: 'pdf_pages_insert_file', file: 'x.pdf', after: 0 },
        {
          op: 'pdf_pages_insert_blank',
          beforePage: 1,
          count: 1,
          paper: { width: 200, height: 400 },
        },
      ],
      files,
    );
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    await reopen(result.bytes!, (doc) => {
      expect(doc.allPageInfos().map(({ index }) => extractPageText(doc, index).trim())).toEqual([
        '',
        'P01',
        'P02',
        'P01',
        'P03',
      ]);
      expect(doc.pageInfo(2).rotation).toBe(1);
      expect(userPermissions(doc)).toMatchObject({ modify: false, assemble: true });
    });
    for (const op of [
      { op: 'pdf_pages_resize', paper: { width: 300, height: 400 } },
      { op: 'pdf_pages_crop', pages: [1], top: 10 },
      { op: 'pdf_watermark_add', text: 'Draft' },
      { op: 'pdf_bookmarks_set', items: [] },
    ])
      expect(await applyPdfOps(bytes, [op], env), op.op).toMatchObject({
        ok: false,
        failure: { error: expect.stringMatching(/does not allow changes/) },
      });
  });

  it('pdf apply numbers a page listed twice once', async () => {
    const { bytes } = await apply(await makeFixture('two-pages'), [
      { op: 'pdf_page_numbers_add', pages: [1, 1], format: 'No. {page}' },
    ]);
    expect((await reopen(bytes!, (doc) => extractPageText(doc, 0))).match(/No\. 1/g)).toHaveLength(
      1,
    );
  });
});
