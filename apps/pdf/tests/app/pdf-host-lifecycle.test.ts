// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { readFile } from 'node:fs/promises';
import { openGeneratedFile } from '@/app/hooks/fileActions';
import { uiStore } from '@/app/stores/uiStore';
import { imagesToPdf } from '@/engine/convert/imagesToPdf';
import { flushSync } from 'svelte';
import { waitFor } from '@testing-library/dom';
import { afterEach, expect, it, vi } from 'vitest';
import type { EditorContext, OfficeFile } from '@gladoffice/platform';
import { mountEditor, type PdfEditorHandle } from '@/web/index';
import { pdfEdits } from '@/app/document/edits';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { xfaWarningStore } from '@/app/forms/xfa-session';
import { captureReadingPosition, readReadingPosition } from '@/app/view/reading-position';
import * as session from '@/app/editor/editorSession';
import { createBlankDocument } from '@/engine/pdfium/create';
import { PdfDocument } from '@/engine/pdfium/document';
import { setFieldValue } from '@/engine/pdfium/forms';
import { saveDocument } from '@/app/document/saveDocument';
import { xfaFixture } from '../engine/helpers/xfa';
import { buildClassicPdf, streamBody } from '../engine/text/pdfFixtures';
import { editDuringSave } from '../../../../tools/testing/edit-during-save.mjs';

vi.mock('@/app/App.svelte', () => ({ default: () => ({}) }));
/** An edit of the user's: the page is drawn again and the change is counted. */
function edit() {
  documentStore.getState().bump();
  pdfEdits.changed('edit: page 1');
}
let handle: PdfEditorHandle | undefined;
afterEach(() => {
  flushSync(() => handle?.dispose());
  handle = undefined;
  vi.restoreAllMocks();
  localStorage.clear();
});
const xfaBytes = () =>
  buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R /AcroForm 4 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
      { num: 3, body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] >>' },
      { num: 4, body: '<< /Fields [] /XFA 5 0 R >>' },
      {
        num: 5,
        body: streamBody(
          '',
          '<xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/"><template xmlns="http://www.xfa.org/schema/xfa-template/3.3/"/></xdp:xdp>',
        ),
      },
    ],
    1,
  );
async function open(bytes?: Uint8Array, more: Partial<EditorContext> = {}) {
  const file: OfficeFile = {
    id: 'source-id',
    name: 'source.pdf',
    bytes: bytes ?? (await createBlankDocument()),
    mimeType: 'application/pdf',
    lastModified: 0,
  };
  const context: EditorContext = {
    file,
    platform: { files: { save: vi.fn(), export: vi.fn() } } as unknown as EditorContext['platform'],
    exportFile: vi.fn(async () => true),
    openNew: vi.fn(),
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    ...more,
  };
  handle = await mountEditor(document.createElement('div'), context);
  return context;
}
function respond(accepted: boolean) {
  const store = xfaWarningStore.getState();
  expect(store.state).not.toBeNull();
  store.respond(store.state!, accepted);
}
function saved(file: OfficeFile, clean = true) {
  flushSync(() =>
    window.dispatchEvent(new CustomEvent('gladoffice-save-complete', { detail: { file, clean } })),
  );
}
it('PDF host installs stable reading identity before load and copies it on Save As', async () => {
  const native = PdfDocument.open;
  const keys: (string | null)[] = [];
  vi.spyOn(PdfDocument, 'open').mockImplementation((...args) => {
    keys.push(viewStore.getState().readingKey);
    return native(...args);
  });
  const context = await open();
  expect(documentStore.getState().file!.bytes).toBe(context.file!.bytes);
  expect(keys[0]).toBe('source-id');
  captureReadingPosition('source-id', {
    page: 0,
    fraction: 0.4,
    zoom: 2,
    zoomMode: 'custom',
    facing: true,
  });
  const opened = documentStore.getState().doc;
  const file = await handle!.save();
  saved({ ...file, id: 'saved-as-id', name: 'copy.pdf' });
  await waitFor(() => expect(documentStore.getState().file?.name).toBe('copy.pdf'));
  await waitFor(() => expect(documentStore.getState().doc === opened).toBe(false));
  expect(viewStore.getState().readingKey).toBe('saved-as-id');
  expect(readReadingPosition('saved-as-id', 1)?.fraction).toBe(0.4);
  expect((await handle!.save({ background: true })).id).toBe('saved-as-id');
});
it('PDF save copies the file once, for the shell, which may give its copy away', async () => {
  await open();
  const { bytes } = documentStore.getState().file!;
  const kept = Uint8Array.from(bytes);
  const copy = vi.spyOn(Uint8Array.prototype, 'slice');
  const file = await handle!.save();
  const copies = copy.mock.contexts.filter((from) => from === bytes).length;
  copy.mockRestore();
  expect(copies).toBe(1);
  file.bytes.fill(0);
  const opened = documentStore.getState().doc;
  saved({ ...file, bytes: kept.slice() });
  await waitFor(() => expect(documentStore.getState().doc === opened).toBe(false));
  expect(documentStore.getState().file!.bytes).toEqual(kept);
});
it('PDF user save cancellation occurs before XFA serialization and preserves dirty state', async () => {
  const context = await open(xfaBytes());
  expect(xfaWarningStore.getState().state?.kind).toBe('open');
  respond(false);
  const pristine = await handle!.save();
  expect(pristine.bytes).toEqual(context.file!.bytes);
  edit();
  const before = documentStore.getState();
  const serialize = vi.spyOn(session, 'currentDocumentBytes');
  const pending = handle!.save();
  const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(xfaWarningStore.getState().state?.kind).toBe('save');
  respond(false);
  await rejected;
  expect(serialize).not.toHaveBeenCalled();
  expect(documentStore.getState().doc).toBe(before.doc);
  expect(documentStore.getState().file?.bytes).toBe(before.file!.bytes);
  expect(documentStore.getState().dirty).toBe(true);
  expect(context.platform.files.save).not.toHaveBeenCalled();
});
it('PDF restored with unsaved edits asks before an XFA save, and no more once it is saved', async () => {
  // the recovery copy: PDFium wrote the filled value, the form's XFA data does not have it
  const edited = await PdfDocument.open(xfaFixture('foreground', true));
  setFieldValue(edited, 0, 0, 'Ada');
  const copy = saveDocument(edited);
  edited.dispose();
  await open(copy, { unsaved: true });
  expect(xfaWarningStore.getState().state?.kind).toBe('open');
  respond(false);
  const cancelled = expect(handle!.save()).rejects.toMatchObject({ name: 'AbortError' });
  expect(xfaWarningStore.getState().state?.kind).toBe('save');
  respond(false);
  await cancelled;
  // a recovery copy never asks
  expect((await handle!.save({ background: true })).bytes).toEqual(copy);
  const pending = handle!.save();
  respond(true);
  const file = await pending;
  expect(file.bytes).toEqual(copy);
  saved(file);
  await waitFor(() => expect(documentStore.getState().loading).toBe(false));
  expect((await handle!.save()).bytes).toEqual(copy);
  expect(xfaWarningStore.getState().state).toBeNull();
});
it('PDF background capture does not disturb a pending user XFA confirmation', async () => {
  await open(xfaBytes());
  respond(false);
  edit();
  const pending = handle!.save();
  const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  const confirmation = xfaWarningStore.getState().state;
  const recovery = await handle!.save({ background: true });
  expect(recovery.bytes.length).toBeGreaterThan(0);
  expect(xfaWarningStore.getState().state).toBe(confirmation);
  expect(documentStore.getState().dirty).toBe(true);
  respond(false);
  await rejected;
});
it('PDF stale serialization and saved receipts cannot clean or replace a newer source', async () => {
  await open();
  const document = documentStore.getState().doc;
  let resolve!: (bytes: Uint8Array) => void;
  vi.spyOn(session, 'currentDocumentBytes').mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const pending = handle!.save();
  const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  await waitFor(() => expect(resolve).toBeTypeOf('function'));
  const replacement = await createBlankDocument(2);
  await documentStore.getState().openBytes({ name: 'new-source.pdf', bytes: replacement });
  resolve(replacement);
  await rejected;
  expect(documentStore.getState().doc).not.toBe(document);
});
it('PDF host disposal cancels pending saves and cannot reopen a released document', async () => {
  await open(xfaBytes());
  respond(false);
  edit();
  const pending = handle!.save();
  const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  handle!.dispose();
  await rejected;
  expect(xfaWarningStore.getState().state).toBeNull();
  expect(documentStore.getState().doc).toBeNull();
  await expect(handle!.save()).rejects.toMatchObject({ name: 'AbortError' });
});

it('PDF Save As adopts its identity while retaining later edits and rejects foreign receipts', async () => {
  await open();
  const captured = await handle!.save();
  const newer = await createBlankDocument(2);
  await documentStore.getState().replaceBytes(newer);
  documentStore.getState().setDirty(true);
  const edited = documentStore.getState().doc;
  saved({ ...captured, id: 'foreign-id', name: 'foreign.pdf', bytes: new Uint8Array([1]) });
  expect(viewStore.getState().readingKey).toBe('source-id');
  saved({ ...captured, id: 'adopted-id', name: 'new-name.pdf' }, false);
  expect(viewStore.getState().readingKey).toBe('adopted-id');
  expect(documentStore.getState().file?.name).toBe('new-name.pdf');
  expect(documentStore.getState().doc).toBe(edited);
  expect(documentStore.getState().dirty).toBe(true);
  expect(documentStore.getState().pages).toHaveLength(2);
});
it('PDF saved-byte adoption cannot erase an edit made while its document is reopening', async () => {
  await open();
  const captured = await handle!.save();
  const candidate = await PdfDocument.open(captured.bytes);
  let resolve!: (doc: PdfDocument) => void;
  vi.spyOn(PdfDocument, 'open').mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  saved({ ...captured, id: 'adopted-id', name: 'new-name.pdf' });
  await waitFor(() => expect(resolve).toBeTypeOf('function'));
  const original = documentStore.getState().doc;
  edit();
  resolve(candidate);
  await waitFor(() => expect(candidate.isDisposed).toBe(true));
  expect(documentStore.getState().doc).toBe(original);
  expect(documentStore.getState().dirty).toBe(true);
  expect(documentStore.getState().file?.name).toBe('new-name.pdf');
});
it('PDF pending XFA confirmation is revoked by a source revision before serialization', async () => {
  await open(xfaBytes());
  respond(false);
  edit();
  const serialize = vi.spyOn(session, 'currentDocumentBytes');
  const pending = handle!.save();
  const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  const token = xfaWarningStore.getState().state!;
  edit();
  xfaWarningStore.getState().respond(token, true);
  await rejected;
  expect(serialize).not.toHaveBeenCalled();
  expect(documentStore.getState().dirty).toBe(true);
});

it('PDF unopened original bytes retain an adopted Save As identity during recovery', async () => {
  await open(new Uint8Array([1, 2, 3]));
  const original = await handle!.save();
  saved({ ...original, id: 'locked-copy-id', name: 'locked-copy.pdf' });
  expect(await handle!.save({ background: true })).toMatchObject({
    id: 'locked-copy-id',
    name: 'locked-copy.pdf',
    bytes: original.bytes,
  });
});

it('PDF: an edit made while a save writes keeps the tab unsaved', async () => {
  // every change is a revision the shell hears (docs/spec/shell.md, Save state)
  const context = await open();
  const onEdit = vi.fn();
  context.onEdit = onEdit;
  const { capture, next } = await editDuringSave({
    save: () => handle!.save(),
    edit,
    reported: () => onEdit.mock.lastCall?.[0] ?? 0,
    saved: (file) => saved(file, false),
  });
  expect([capture.rev, next.rev]).toEqual([2, 3]);
  expect(documentStore.getState().dirty).toBe(true);
  expect(context.onDirty).not.toHaveBeenCalled();
});

it('PDF: an edit made while a save is finished is a later revision, and the save still holds', async () => {
  const context = await open();
  const onEdit = vi.fn();
  context.onEdit = onEdit;
  edit();
  const real = session.currentDocumentBytes;
  const serialize = vi
    .spyOn(session, 'currentDocumentBytes')
    .mockImplementationOnce(async (onRead) => {
      const bytes = await real(onRead);
      edit();
      return bytes;
    });
  const file = await handle!.save();
  expect(serialize).toHaveBeenCalledTimes(1);
  expect([file.rev, onEdit.mock.lastCall![0]]).toEqual([1, 2]);
  saved(file);
  expect(documentStore.getState().dirty).toBe(true);
});

it('PDF generated files after password cancellation open a new tab and preserve the encrypted original', async () => {
  const encrypted = new Uint8Array(await readFile('tests/fixtures/encryption/AES-256.pdf'));
  const context = await open(encrypted);
  expect(documentStore.getState().doc).toBeNull();
  expect(uiStore.getState().passwordPrompt).not.toBeNull();
  uiStore.getState().setPasswordPrompt(null);
  const generated = await imagesToPdf([
    { width: 1, height: 1, rgba: new Uint8Array([255, 0, 0, 255]) },
  ]);
  flushSync(() => {
    expect(openGeneratedFile({ name: 'image.pdf', bytes: generated })).toBe(true);
  });
  const sourceSave = await handle!.save();
  expect(sourceSave.bytes).toEqual(encrypted);
  expect(sourceSave.id).toBe(context.file!.id);
  expect(context.openNew).toHaveBeenCalledOnce();
  const newFile = vi.mocked(context.openNew!).mock.calls[0]![0];
  expect(newFile.id).not.toBe(context.file!.id);
  expect(newFile.name).toBe('image.pdf');
  expect(newFile.bytes).toBe(generated);
  const output = await PdfDocument.open(newFile.bytes);
  expect(output.pageCount).toBe(1);
  output.dispose();
  expect(documentStore.getState().doc).toBeNull();
  expect(context.onDirty).not.toHaveBeenCalled();
});
