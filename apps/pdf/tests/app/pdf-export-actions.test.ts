// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { numberedPages } from '../engine/helpers/page-tools';
import { exportPdfAs } from '@/web/control-export';
import { makeFixture } from '../engine/helpers/fixtures';
import { setPlatform, type Platform } from '@/platform';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { uiStore } from '@/app/stores/uiStore';
import { convertActions } from '@/app/convert/convertActions';
import { pageActions } from '@/app/document/pageActions';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { readMetadata, writeMetadata } from '@/engine/pdfium/metadata';
import {
  encryptDocument,
  isOwnerUnlocked,
  readPermissions,
  unlockOwner,
  PERMISSION,
} from '@/engine/pdfium/security';
import {
  currentDocumentBytes,
  attachToCurrentDocument,
  editorStore,
} from '@/app/editor/editorSession';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { readDocument } from '@/app/document/runDocumentOp';
import { unzipSync } from 'fflate';
import { imagesToPdf, imagePlacements } from '@/engine/convert';
import { UserFacingError } from '@/app/error-message';
import { recordToasts } from './toasts';
import { t } from '@/app/i18n.svelte';
import { addAttachment } from '@/engine/pdfium/attachments';
import { writeBookmarks } from '@/engine/pdfium/bookmarks';
import { notCopied } from '@/engine/pdfium/not-copied';
import { buildClassicPdf } from '../engine/text/pdfFixtures';

const saveAs = vi.fn<Platform['saveAs']>();
const documents: PdfDocument[] = [];
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  saveAs.mockReset().mockResolvedValue({ ok: true });
  setPlatform({ openFiles: vi.fn(), saveAs, openExternal: vi.fn() });
  uiStore.setState({ errorDialog: null, busy: null });
});
afterEach(() => {
  vi.restoreAllMocks();
  documentStore.getState().close();
  for (const doc of documents.splice(0)) if (!doc.isDisposed) doc.dispose();
});
async function openText() {
  await documentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await makeFixture('text') });
  const doc = documentStore.getState().doc!;
  documents.push(doc);
  return doc;
}
async function editText() {
  const doc = await openText();
  writeMetadata(doc, {
    title: 'Source title',
    author: 'Example Author',
    custom: { Audit: 'retained' },
  });
  documentStore.getState().bump();
  await attachToCurrentDocument();
  const page = readPage(editorStore, 0);
  const run = page.runs.find((item) => item.text.includes('Hello'))!;
  editorStore.dispatch(
    new EditTextCommand({ pageIndex: 0, runId: run.id, nextText: 'Hello edited PDF' }),
  );
  return doc;
}

it('Batch PNG exports three PDF pages in order with page progress', async () => {
  await documentStore.getState().openBytes({ name: 'book.pdf', bytes: await numberedPages(3) });
  const onProgress = vi.fn();
  const file = await exportPdfAs('png', { onProgress }, true);
  expect(file.mimeType).toBe('application/zip');
  const pages = unzipSync(file.bytes);
  expect(Object.keys(pages)).toEqual(['book-01.png', 'book-02.png', 'book-03.png']);
  for (const bytes of Object.values(pages))
    expect([...bytes.slice(0, 4)]).toEqual([137, 80, 78, 71]);
  expect(onProgress.mock.calls).toEqual([1, 2, 3].map((done) => [{ done, total: 3 }]));
});

it('Batch PNG exports one PDF page as a PNG', async () => {
  await documentStore.getState().openBytes({ name: 'book.pdf', bytes: await numberedPages(1) });
  const file = await exportPdfAs('png', undefined, true);
  expect(file.mimeType).toBe('image/png');
  expect([...file.bytes.slice(0, 4)]).toEqual([137, 80, 78, 71]);
});

describe('PDF export action audit', () => {
  it('dirty text exports include current edits while preserving source metadata and history', async () => {
    const source = await editText();
    const history = editorStore.history.size();
    const metadata = readMetadata(source);
    expect(await convertActions.toText()).toBe(true);
    expect(saveAs).toHaveBeenCalledOnce();
    const [name, bytes] = saveAs.mock.calls[0]!;
    expect(name).toBe('source.txt');
    expect(new TextDecoder().decode(bytes)).toContain('Hello edited PDF');
    expect(documentStore.getState().doc).toBe(source);
    expect(documentStore.getState().dirty).toBe(true);
    expect(editorStore.history.size()).toEqual(history);
    expect(readMetadata(source)).toEqual(metadata);
  });

  it.each([true, false])(
    'extracted PDF output uses dirty content and leaves source state unchanged on delivery %s',
    async (ok) => {
      const source = await editText();
      saveAs.mockResolvedValue({ ok, ...(ok ? {} : { cancelled: true }) });
      const history = editorStore.history.size();
      const before = await currentDocumentBytes();
      expect(await pageActions.extract([0])).toBe(ok);
      const [name, bytes] = saveAs.mock.calls[0]!;
      expect(name).toBe('source-pages.pdf');
      const output = await PdfDocument.open(bytes);
      documents.push(output);
      expect(output.pageCount).toBe(1);
      expect(extractPageText(output, 0)).toContain('Hello edited PDF');
      expect(await currentDocumentBytes()).toEqual(before);
      expect(documentStore.getState().doc).toBe(source);
      expect(documentStore.getState().dirty).toBe(true);
      expect(editorStore.history.size()).toEqual(history);
      expect(historyStore.getState().past).toHaveLength(0);
      expect(readMetadata(source)).toMatchObject({
        title: 'Source title',
        author: 'Example Author',
      });
    },
  );

  it('primary PDF serialization retains edited text and metadata without claiming persistence', async () => {
    await editText();
    const bytes = await currentDocumentBytes();
    const reopened = await PdfDocument.open(bytes!);
    documents.push(reopened);
    expect(extractPageText(reopened, 0)).toContain('Hello edited PDF');
    expect(readMetadata(reopened)).toMatchObject({
      title: 'Source title',
      author: 'Example Author',
      custom: { Audit: 'retained' },
    });
    expect(documentStore.getState().dirty).toBe(true);
    expect(saveAs).not.toHaveBeenCalled();
  });

  it('text export rejects a user-password document whose copy permission is denied', async () => {
    const original = await openText();
    encryptDocument(original, {
      userPassword: 'reader',
      ownerPassword: 'owner',
      permissions: PERMISSION.PRINT,
    });
    await documentStore
      .getState()
      .openBytes({ name: 'restricted.pdf', bytes: original.save() }, 'reader');
    const restricted = documentStore.getState().doc!;
    expect(readPermissions(restricted).copy).toBe(false);
    expect(isOwnerUnlocked(restricted)).toBe(false);
    expect(await convertActions.toText()).toBe(false);
    expect(saveAs).not.toHaveBeenCalled();
    expect(documentStore.getState().dirty).toBe(false);
  });

  it('owner-unlocked copy permission permits text export without removing source security', async () => {
    const original = await openText();
    encryptDocument(original, {
      userPassword: 'reader',
      ownerPassword: 'owner',
      permissions: PERMISSION.PRINT,
    });
    await documentStore
      .getState()
      .openBytes({ name: 'restricted.pdf', bytes: original.save() }, 'reader');
    const restricted = documentStore.getState().doc!;
    expect(unlockOwner(restricted, 'owner')).toBe(true);
    expect(await convertActions.toText()).toBe(true);
    expect(new TextDecoder().decode(saveAs.mock.calls[0]![1])).toContain('Hello One True Doc');
    expect(documentStore.getState().dirty).toBe(false);
  });

  it('a pending read result is discarded when the source revision changes', async () => {
    const source = await openText();
    let finish!: () => void;
    let started!: () => void;
    const entered = new Promise<void>((resolve) => {
      started = resolve;
    });
    const pending = readDocument('audit', async (doc) => {
      started();
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      return extractPageText(doc, 0);
    });
    await entered;
    writeMetadata(source, { title: 'Changed during export' });
    documentStore.getState().bump();
    finish();
    expect(await pending).toBeNull();
    expect(readMetadata(source).title).toBe('Changed during export');
  });

  it.each(['extract', 'split'] as const)(
    'page %s rejects denied copy permission without delivery',
    async (kind) => {
      const original = await openText();
      encryptDocument(original, {
        userPassword: 'reader',
        ownerPassword: 'owner',
        permissions: PERMISSION.PRINT,
      });
      await documentStore
        .getState()
        .openBytes({ name: 'restricted.pdf', bytes: original.save() }, 'reader');
      expect(
        await (kind === 'extract' ? pageActions.extract([0]) : pageActions.split({ every: 1 })),
      ).toBe(false);
      expect(saveAs).not.toHaveBeenCalled();
    },
  );

  it('Extract and Split name what they leave out of the new files, and nothing for a plain PDF', async () => {
    const page = { body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] >>' };
    const doc = await PdfDocument.open(
      buildClassicPdf(
        [
          {
            num: 1,
            body: '<< /Type /Catalog /Pages 2 0 R /StructTreeRoot 5 0 R /MarkInfo << /Marked true >> /PageLabels << /Nums [0 << /S /r >>] >> >>',
          },
          { num: 2, body: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>' },
          { num: 3, ...page },
          { num: 4, ...page },
          { num: 5, body: '<< /Type /StructTreeRoot >>' },
        ],
        1,
      ),
    );
    writeBookmarks(doc, [{ title: 'Two', pageIndex: 1, children: [] }]);
    addAttachment(doc, 'data.txt', new Uint8Array([1]));
    encryptDocument(doc, { userPassword: 'reader', ownerPassword: 'owner' });
    const bytes = doc.save();
    doc.dispose();
    await documentStore.getState().openBytes({ name: 'full.pdf', bytes }, 'reader');
    const toasts = recordToasts();
    const parts = 'Tags, Attachments, Password protection';
    expect(await pageActions.extract([0])).toBe(true);
    const output = await PdfDocument.open(saveAs.mock.calls[0]![1]);
    documents.push(output);
    expect(notCopied(output)).toEqual([]);
    expect(await pageActions.extract([0, 1], true)).toBe(true);
    expect(await pageActions.split({ every: 1 })).toBe(true);
    const notice = { text: t('dialogs.extract.notCopied', { parts }), kind: 'info' };
    expect(toasts).toMatchObject([notice, notice, notice]);

    saveAs.mockResolvedValue({ ok: false, cancelled: true });
    expect(await pageActions.extract([0])).toBe(false);
    saveAs.mockResolvedValue({ ok: true });
    await openText();
    expect(await pageActions.extract([0])).toBe(true);
    expect(toasts).toHaveLength(3);
  });

  it('splitting an authorized encrypted source reopens real PDF output without changing source security', async () => {
    const original = await openText();
    encryptDocument(original, {
      userPassword: 'reader',
      ownerPassword: 'owner',
      permissions: PERMISSION.COPY,
    });
    await documentStore
      .getState()
      .openBytes({ name: 'restricted.pdf', bytes: original.save() }, 'reader');
    const source = documentStore.getState().doc!;
    const before = await currentDocumentBytes();
    expect(await pageActions.split({ every: 1 })).toBe(true);
    const [name, bytes] = saveAs.mock.calls[0]!;
    expect(name).toBe('restricted-split.zip');
    const parts = unzipSync(bytes);
    expect(Object.keys(parts)).toEqual(['restricted-1-1.pdf']);
    const output = await PdfDocument.open(parts['restricted-1-1.pdf']!);
    documents.push(output);
    expect(extractPageText(output, 0)).toContain('Hello One True Doc');
    expect(await currentDocumentBytes()).toEqual(before);
    expect(documentStore.getState().doc).toBe(source);
    expect(documentStore.getState().password).toBe('reader');
    expect(documentStore.getState().dirty).toBe(false);
  });

  it('page splitting cannot export after its source is replaced during a snapshot', async () => {
    await openText();
    const replacement = await PdfDocument.open(await makeFixture('blank'));
    documents.push(replacement);
    const pending = pageActions.split({ every: 1 });
    documentStore.setState({
      doc: replacement,
      file: { name: 'replacement.pdf', bytes: replacement.save() },
      synced: true,
    });
    expect(await pending).toBe(false);
    expect(saveAs).not.toHaveBeenCalled();
  });

  it('an asynchronous export cannot read or name a replacement document', async () => {
    await openText();
    const replacement = await PdfDocument.open(await makeFixture('blank'));
    documents.push(replacement);
    const pending = convertActions.toText();
    // The source changes while readDocument awaits its current-byte snapshot.
    documentStore.setState({
      doc: replacement,
      file: { name: 'replacement.pdf', bytes: replacement.save() },
      synced: true,
    });
    expect(await pending).toBe(false);
    expect(saveAs).not.toHaveBeenCalled();
    expect(documentStore.getState().doc).toBe(replacement);
    expect(documentStore.getState().dirty).toBe(false);
  });

  it.each(['text', 'extract', 'split'] as const)(
    '%s export rejects a pending open intent before reading the visible old source',
    async (kind) => {
      await openText();
      documentStore.setState({ loading: true });
      const result =
        kind === 'text'
          ? await convertActions.toText()
          : kind === 'extract'
            ? await pageActions.extract([0])
            : await pageActions.split({ every: 1 });
      expect(result).toBe(false);
      expect(saveAs).not.toHaveBeenCalled();
    },
  );

  it('a failed newer open invalidates a pending read even when the old native document remains', async () => {
    const source = await openText();
    let finish!: () => void;
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const pending = readDocument('read', async () => {
      entered();
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      return 'old source';
    });
    await started;
    await expect(
      documentStore.getState().openBytes({ name: 'broken.pdf', bytes: new Uint8Array([1]) }),
    ).rejects.toThrow();
    expect(documentStore.getState().doc).toBe(source);
    expect(documentStore.getState().loading).toBe(false);
    finish();
    expect(await pending).toBeNull();
  });
});

it('PDF Save image as shows an error toast when the save fails', async () => {
  const rgba = new Uint8Array(80 * 60 * 4).fill(200);
  await documentStore.getState().openBytes({
    name: 'picture.pdf',
    bytes: await imagesToPdf([{ width: 80, height: 60, rgba }]),
  });
  documents.push(documentStore.getState().doc!);
  const [{ objectIndex }] = imagePlacements(documentStore.getState().doc!, 0);
  const toasts = recordToasts();
  const errors = () => toasts.filter((toast) => toast.kind === 'error');

  expect(await convertActions.saveImage(0, objectIndex!)).toBe(true);
  expect(saveAs.mock.calls[0]![0]).toBe('page1-image1.png');
  // closing the picker is the user's choice: nothing to report
  saveAs.mockResolvedValueOnce({ ok: false, cancelled: true });
  expect(await convertActions.saveImage(0, objectIndex!)).toBe(false);
  expect(errors()).toEqual([]);
  // a write that failed in the shell says so, in the shell's words
  saveAs.mockRejectedValueOnce(new UserFacingError('The disk is full.'));
  expect(await convertActions.saveImage(0, objectIndex!)).toBe(false);
  expect(errors().map((toast) => toast.text)).toEqual(['The disk is full.']);
  // so does a stale selection: its object index no longer resolves to an image
  expect(await convertActions.saveImage(0, objectIndex! + 99)).toBe(false);
  expect(errors()).toHaveLength(2);
});
