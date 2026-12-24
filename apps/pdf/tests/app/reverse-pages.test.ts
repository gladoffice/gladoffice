// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { encryptFixture, makeFixture } from '../engine/helpers/fixtures';
import { pageActions } from '@/app/document/pageActions';
import { redoDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { viewStore } from '@/app/stores/viewStore';
import { attachToCurrentDocument, editorStore } from '@/app/editor/editorSession';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { PdfDocument } from '@/engine/pdfium/document';
import { insertBlankPage } from '@/engine/pdfium/pages';
import { readBookmarks, writeBookmarks } from '@/engine/pdfium/bookmarks';
import { addLink, readLinks } from '@/engine/pdfium/links';
import { extractDocumentText } from '@/engine/pdfium/text';
import { isEncrypted } from '@/engine/pdfium/security';
import { RawPdf } from '@/engine/text/pdfdoc/raw';
import { fromLatin1, toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { readMetadata } from '@/engine/pdfium/metadata';
import { saveDocument } from '@/app/document/saveDocument';
import { buildClassicPdf, buildXrefStreamPdf } from '../engine/text/pdfFixtures';

async function source(): Promise<Uint8Array> {
  const doc = await PdfDocument.open(await makeFixture('text'));
  try {
    insertBlankPage(doc, 1, { width: 400, height: 500 });
    insertBlankPage(doc, 2, { width: 200, height: 300 });
    writeBookmarks(doc, [{ title: 'First page', pageIndex: 0, children: [] }]);
    addLink(doc, 2, { left: 10, bottom: 10, right: 80, top: 40 }, { pageIndex: 0 });
    return doc.save();
  } finally {
    doc.dispose();
  }
}

afterEach(() => {
  viewStore.getState().setTool('hand');
  documentStore.getState().close();
});

describe('PDF Reverse', () => {
  it('PDF Reverse reverses every page once while retaining bookmark and link targets', async () => {
    const bytes = await source();
    await documentStore.getState().openBytes({ name: 'pages.pdf', bytes });
    const before = (await RawPdf.parse(bytes))!.pageNumbers();
    viewStore.getState().setSelectedPages([1]);
    expect(await pageActions.reverse()).toBe(true);
    const state = documentStore.getState();
    expect((await RawPdf.parse(state.file!.bytes))!.pageNumbers()).toEqual([...before].reverse());
    expect(state.pages.map((page) => page.width)).toEqual([200, 400, 595]);
    expect(readBookmarks(state.doc!)[0]).toMatchObject({ title: 'First page', pageIndex: 2 });
    expect(readLinks(state.doc!, 0)[0]?.pageIndex).toBe(2);
    expect(viewStore.getState().selectedPages).toEqual([]);
    expect(historyStore.getState().past).toHaveLength(1);
  });

  it('PDF Reverse undo restores the original order and flushed text edits', async () => {
    await documentStore.getState().openBytes({ name: 'edited.pdf', bytes: await source() });
    await attachToCurrentDocument();
    const run = readPage(editorStore, 0).runs[0]!;
    editorStore.dispatch(
      new EditTextCommand({ pageIndex: 0, runId: run.id, nextText: 'Edited before reverse' }),
    );
    expect(await pageActions.reverse()).toBe(true);
    expect(extractDocumentText(documentStore.getState().doc!)).toEqual([
      '',
      '',
      'Edited before reverse',
    ]);
    expect(await undoDocumentOp()).toBe(true);
    expect(extractDocumentText(documentStore.getState().doc!)).toEqual([
      'Edited before reverse',
      '',
      '',
    ]);
    expect(documentStore.getState().pages.map((page) => page.width)).toEqual([595, 400, 200]);
    expect(await redoDocumentOp()).toBe(true);
    expect(extractDocumentText(documentStore.getState().doc!)[2]).toBe('Edited before reverse');
  });

  it('PDF Reverse works in a protected PDF, whose password, bookmarks and links stay', async () => {
    const bytes = await encryptFixture(await source(), 'reader', 'owner');
    await documentStore.getState().openBytes({ name: 'protected.pdf', bytes }, 'reader');
    expect(await pageActions.moveTo([1], 1)).toBe(true);
    expect(historyStore.getState().past).toEqual([]);
    expect(await pageActions.reverse()).toBe(true);
    const state = documentStore.getState();
    expect(state.pages.map((page) => page.width)).toEqual([200, 400, 595]);
    expect(readBookmarks(state.doc!)[0]).toMatchObject({ title: 'First page', pageIndex: 2 });
    expect(readLinks(state.doc!, 0)[0]?.pageIndex).toBe(2);
    expect(isEncrypted(state.doc!)).toBe(true);
    expect(state.password).toBe('reader');
    expect(await undoDocumentOp()).toBe(true);
    expect(documentStore.getState().file!.bytes).toEqual(bytes);
  });

  it.each([
    ['a table', buildClassicPdf, false],
    ['a cross-reference stream', buildXrefStreamPdf, false],
    ['a protected file', buildClassicPdf, true],
  ])(
    'the title, author and dates stay when pages move and the PDF is saved: %s',
    async (_, build, isProtected) => {
      const page = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>';
      const plain = build(
        [
          { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
          { num: 2, body: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>' },
          ...[3, 4, 5].map((num) => ({ num, body: page })),
          {
            num: 6,
            body: '<< /Title (Plan) /Author (Ann) /CreationDate (D:20200102030405Z) /ModDate (D:20210102030405Z) >>',
          },
        ],
        1,
      );
      const named = fromLatin1(
        toLatin1(plain).replace(/\/Root 1 0 R(?! \/Info)/, '$& /Info 6 0 R'),
      );
      const bytes = isProtected ? await encryptFixture(named, 'reader', 'owner') : named;
      const password = isProtected ? 'reader' : undefined;
      await documentStore.getState().openBytes({ name: 'named.pdf', bytes }, password);
      const before = readMetadata(documentStore.getState().doc!);
      expect(before).toMatchObject({ title: 'Plan', author: 'Ann' });
      expect(await pageActions.moveTo([0], 2)).toBe(true);
      expect(await pageActions.reverse()).toBe(true);
      const { file, doc } = documentStore.getState();
      for (const written of [file!.bytes, saveDocument(doc!)]) {
        // PDFium looks in the older trailers too, most readers in the newest alone
        const text = toLatin1(written);
        const newest = text.slice(Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text)![1]));
        expect(newest).toMatch(/\/Info \d+ 0 R/);
        const saved = await PdfDocument.open(written, password);
        expect(readMetadata(saved)).toEqual(before);
        expect(isEncrypted(saved)).toBe(isProtected);
        saved.dispose();
      }
    },
  );

  it('PDF Reverse leaves a one-page document and empty history unchanged', async () => {
    const bytes = await makeFixture('blank');
    await documentStore.getState().openBytes({ name: 'single.pdf', bytes });
    expect(await pageActions.reverse()).toBe(true);
    expect(documentStore.getState().file!.bytes).toBe(bytes);
    expect(documentStore.getState().dirty).toBe(false);
    expect(historyStore.getState().past).toEqual([]);
  });
});
