// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { encryptFixture, makeFixture } from '../engine/helpers/fixtures';
import { pageActions } from '@/app/document/pageActions';
import { redoDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { useViewStore } from '@/app/stores/viewStore';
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
  useViewStore.getState().setTool('hand');
  useDocumentStore.getState().close();
});

describe('PDF Reverse', () => {
  it('PDF Reverse reverses every page once while retaining bookmark and link targets', async () => {
    const bytes = await source();
    await useDocumentStore.getState().openBytes({ name: 'pages.pdf', bytes });
    const before = (await RawPdf.parse(bytes))!.pageNumbers();
    useViewStore.getState().setSelectedPages([1]);
    expect(await pageActions.reverse()).toBe(true);
    const state = useDocumentStore.getState();
    expect((await RawPdf.parse(state.file!.bytes))!.pageNumbers()).toEqual([...before].reverse());
    expect(state.pages.map((page) => page.width)).toEqual([200, 400, 595]);
    expect(readBookmarks(state.doc!)[0]).toMatchObject({ title: 'First page', pageIndex: 2 });
    expect(readLinks(state.doc!, 0)[0]?.pageIndex).toBe(2);
    expect(useViewStore.getState().selectedPages).toEqual([]);
    expect(useHistoryStore.getState().past).toHaveLength(1);
  });

  it('PDF Reverse undo restores the original order and flushed text edits', async () => {
    await useDocumentStore.getState().openBytes({ name: 'edited.pdf', bytes: await source() });
    await attachToCurrentDocument();
    const run = readPage(editorStore, 0).runs[0]!;
    editorStore.dispatch(
      new EditTextCommand({ pageIndex: 0, runId: run.id, nextText: 'Edited before reverse' }),
    );
    expect(await pageActions.reverse()).toBe(true);
    expect(extractDocumentText(useDocumentStore.getState().doc!)).toEqual([
      '',
      '',
      'Edited before reverse',
    ]);
    expect(await undoDocumentOp()).toBe(true);
    expect(extractDocumentText(useDocumentStore.getState().doc!)).toEqual([
      'Edited before reverse',
      '',
      '',
    ]);
    expect(useDocumentStore.getState().pages.map((page) => page.width)).toEqual([595, 400, 200]);
    expect(await redoDocumentOp()).toBe(true);
    expect(extractDocumentText(useDocumentStore.getState().doc!)[2]).toBe('Edited before reverse');
  });

  it('PDF Reverse preserves encryption or leaves the source untouched on an unsupported transform', async () => {
    const bytes = await encryptFixture(await source(), 'reader', 'owner');
    await useDocumentStore.getState().openBytes({ name: 'protected.pdf', bytes }, 'reader');
    const before = useDocumentStore.getState().doc;
    useViewStore.getState().setSelectedPages([2]);
    expect(await pageActions.reverse()).toBe(false);
    expect(useDocumentStore.getState().doc).toBe(before);
    expect(useDocumentStore.getState().file!.bytes).toBe(bytes);
    expect(isEncrypted(before!)).toBe(true);
    expect(useDocumentStore.getState().dirty).toBe(false);
    expect(useHistoryStore.getState().past).toEqual([]);
    expect(useViewStore.getState().selectedPages).toEqual([2]);
  });

  it('PDF Reverse leaves a one-page document and empty history unchanged', async () => {
    const bytes = await makeFixture('blank');
    await useDocumentStore.getState().openBytes({ name: 'single.pdf', bytes });
    expect(await pageActions.reverse()).toBe(true);
    expect(useDocumentStore.getState().file!.bytes).toBe(bytes);
    expect(useDocumentStore.getState().dirty).toBe(false);
    expect(useHistoryStore.getState().past).toEqual([]);
  });
});
