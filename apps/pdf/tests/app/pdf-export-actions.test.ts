// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { setPlatform, type Platform } from '@/platform';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { useUiStore } from '@/app/stores/uiStore';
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

const saveAs = vi.fn<Platform['saveAs']>();
const documents: PdfDocument[] = [];
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  saveAs.mockReset().mockResolvedValue({ ok: true });
  setPlatform({ openFiles: vi.fn(), saveAs, openExternal: vi.fn() });
  useUiStore.setState({ errorDialog: null, toasts: [], busy: null });
});
afterEach(() => {
  vi.restoreAllMocks();
  useDocumentStore.getState().close();
  for (const doc of documents.splice(0)) if (!doc.isDisposed) doc.dispose();
});
async function openText() {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await makeFixture('text') });
  const doc = useDocumentStore.getState().doc!;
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
  useDocumentStore.getState().bump();
  await attachToCurrentDocument();
  const page = readPage(editorStore, 0);
  const run = page.runs.find((item) => item.text.includes('Hello'))!;
  editorStore.dispatch(
    new EditTextCommand({ pageIndex: 0, runId: run.id, nextText: 'Hello edited PDF' }),
  );
  return doc;
}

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
    expect(useDocumentStore.getState().doc).toBe(source);
    expect(useDocumentStore.getState().dirty).toBe(true);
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
      expect(useDocumentStore.getState().doc).toBe(source);
      expect(useDocumentStore.getState().dirty).toBe(true);
      expect(editorStore.history.size()).toEqual(history);
      expect(useHistoryStore.getState().past).toHaveLength(0);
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
    expect(useDocumentStore.getState().dirty).toBe(true);
    expect(saveAs).not.toHaveBeenCalled();
  });

  it('text export rejects a user-password document whose copy permission is denied', async () => {
    const original = await openText();
    encryptDocument(original, {
      userPassword: 'reader',
      ownerPassword: 'owner',
      permissions: PERMISSION.PRINT,
    });
    await useDocumentStore
      .getState()
      .openBytes({ name: 'restricted.pdf', bytes: original.save() }, 'reader');
    const restricted = useDocumentStore.getState().doc!;
    expect(readPermissions(restricted).copy).toBe(false);
    expect(isOwnerUnlocked(restricted)).toBe(false);
    expect(await convertActions.toText()).toBe(false);
    expect(saveAs).not.toHaveBeenCalled();
    expect(useDocumentStore.getState().dirty).toBe(false);
  });

  it('owner-unlocked copy permission permits text export without removing source security', async () => {
    const original = await openText();
    encryptDocument(original, {
      userPassword: 'reader',
      ownerPassword: 'owner',
      permissions: PERMISSION.PRINT,
    });
    await useDocumentStore
      .getState()
      .openBytes({ name: 'restricted.pdf', bytes: original.save() }, 'reader');
    const restricted = useDocumentStore.getState().doc!;
    expect(unlockOwner(restricted, 'owner')).toBe(true);
    expect(await convertActions.toText()).toBe(true);
    expect(new TextDecoder().decode(saveAs.mock.calls[0]![1])).toContain('Hello GladOffice PDF');
    expect(useDocumentStore.getState().dirty).toBe(false);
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
    useDocumentStore.getState().bump();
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
      await useDocumentStore
        .getState()
        .openBytes({ name: 'restricted.pdf', bytes: original.save() }, 'reader');
      expect(
        await (kind === 'extract' ? pageActions.extract([0]) : pageActions.split({ every: 1 })),
      ).toBe(false);
      expect(saveAs).not.toHaveBeenCalled();
    },
  );

  it('splitting an authorized encrypted source reopens real PDF output without changing source security', async () => {
    const original = await openText();
    encryptDocument(original, {
      userPassword: 'reader',
      ownerPassword: 'owner',
      permissions: PERMISSION.COPY,
    });
    await useDocumentStore
      .getState()
      .openBytes({ name: 'restricted.pdf', bytes: original.save() }, 'reader');
    const source = useDocumentStore.getState().doc!;
    const before = await currentDocumentBytes();
    expect(await pageActions.split({ every: 1 })).toBe(true);
    const [name, bytes] = saveAs.mock.calls[0]!;
    expect(name).toBe('restricted-split.zip');
    const parts = unzipSync(bytes);
    expect(Object.keys(parts)).toEqual(['restricted-1-1.pdf']);
    const output = await PdfDocument.open(parts['restricted-1-1.pdf']!);
    documents.push(output);
    expect(extractPageText(output, 0)).toContain('Hello GladOffice PDF');
    expect(await currentDocumentBytes()).toEqual(before);
    expect(useDocumentStore.getState().doc).toBe(source);
    expect(useDocumentStore.getState().password).toBe('reader');
    expect(useDocumentStore.getState().dirty).toBe(false);
  });

  it('page splitting cannot export after its source is replaced during a snapshot', async () => {
    await openText();
    const replacement = await PdfDocument.open(await makeFixture('blank'));
    documents.push(replacement);
    const pending = pageActions.split({ every: 1 });
    useDocumentStore.setState({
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
    useDocumentStore.setState({
      doc: replacement,
      file: { name: 'replacement.pdf', bytes: replacement.save() },
      synced: true,
    });
    expect(await pending).toBe(false);
    expect(saveAs).not.toHaveBeenCalled();
    expect(useDocumentStore.getState().doc).toBe(replacement);
    expect(useDocumentStore.getState().dirty).toBe(false);
  });

  it.each(['text', 'extract', 'split'] as const)(
    '%s export rejects a pending open intent before reading the visible old source',
    async (kind) => {
      await openText();
      useDocumentStore.setState({ loading: true });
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
      useDocumentStore.getState().openBytes({ name: 'broken.pdf', bytes: new Uint8Array([1]) }),
    ).rejects.toThrow();
    expect(useDocumentStore.getState().doc).toBe(source);
    expect(useDocumentStore.getState().loading).toBe(false);
    finish();
    expect(await pending).toBeNull();
  });
});
