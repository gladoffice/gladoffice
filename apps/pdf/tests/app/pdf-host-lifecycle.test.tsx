// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { readFile } from 'node:fs/promises';
import { openGeneratedFile } from '@/app/hooks/useFileActions';
import { useUiStore } from '@/app/stores/uiStore';
import { imagesToPdf } from '@/engine/convert/imagesToPdf';
import { act, cleanup, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { EditorContext, OfficeFile } from '@gladoffice/platform';
import { mountEditor, type PdfEditorHandle } from '@/web/index';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { useXfaWarningStore } from '@/app/forms/xfa-session';
import { captureReadingPosition, readReadingPosition } from '@/app/view/reading-position';
import * as session from '@/app/editor/editorSession';
import { createBlankDocument } from '@/engine/pdfium/create';
import { PdfDocument } from '@/engine/pdfium/document';
import { buildClassicPdf, streamBody } from '../engine/text/pdfFixtures';

vi.mock('@/app/App', () => ({ App: () => null }));
let handle: PdfEditorHandle | undefined;
afterEach(() => {
  cleanup();
  act(() => handle?.dispose());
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
async function open(bytes?: Uint8Array) {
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
  };
  handle = await act(() => mountEditor(document.createElement('div'), context));
  return context;
}
function respond(accepted: boolean) {
  const store = useXfaWarningStore.getState();
  expect(store.state).not.toBeNull();
  store.respond(store.state!, accepted);
}
function saved(file: OfficeFile, clean = true) {
  act(() =>
    window.dispatchEvent(new CustomEvent('gladoffice-save-complete', { detail: { file, clean } })),
  );
}
it('PDF host installs stable reading identity before load and copies it on Save As', async () => {
  const native = PdfDocument.open;
  const keys: (string | null)[] = [];
  vi.spyOn(PdfDocument, 'open').mockImplementation((...args) => {
    keys.push(useViewStore.getState().readingKey);
    return native(...args);
  });
  await open();
  expect(keys[0]).toBe('source-id');
  captureReadingPosition('source-id', {
    page: 0,
    fraction: 0.4,
    zoom: 2,
    zoomMode: 'custom',
    facing: true,
  });
  const file = await handle!.save();
  saved({ ...file, id: 'saved-as-id', name: 'copy.pdf' });
  await waitFor(() => expect(useDocumentStore.getState().file?.name).toBe('copy.pdf'));
  expect(useViewStore.getState().readingKey).toBe('saved-as-id');
  expect(readReadingPosition('saved-as-id', 1)?.fraction).toBe(0.4);
  expect((await handle!.save({ background: true })).id).toBe('saved-as-id');
});
it('PDF user save cancellation occurs before XFA serialization and preserves dirty state', async () => {
  const context = await open(xfaBytes());
  expect(useXfaWarningStore.getState().state?.kind).toBe('open');
  respond(false);
  const pristine = await handle!.save();
  expect(pristine.bytes).toEqual(context.file!.bytes);
  useDocumentStore.getState().bump();
  const before = useDocumentStore.getState();
  const serialize = vi.spyOn(session, 'currentDocumentBytes');
  const pending = handle!.save();
  const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(useXfaWarningStore.getState().state?.kind).toBe('save');
  respond(false);
  await rejected;
  expect(serialize).not.toHaveBeenCalled();
  expect(useDocumentStore.getState().doc).toBe(before.doc);
  expect(useDocumentStore.getState().file?.bytes).toBe(before.file!.bytes);
  expect(useDocumentStore.getState().dirty).toBe(true);
  expect(context.platform.files.save).not.toHaveBeenCalled();
});
it('PDF background capture does not disturb a pending user XFA confirmation', async () => {
  await open(xfaBytes());
  respond(false);
  useDocumentStore.getState().bump();
  const pending = handle!.save();
  const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  const confirmation = useXfaWarningStore.getState().state;
  const recovery = await handle!.save({ background: true });
  expect(recovery.bytes.length).toBeGreaterThan(0);
  expect(useXfaWarningStore.getState().state).toBe(confirmation);
  expect(useDocumentStore.getState().dirty).toBe(true);
  respond(false);
  await rejected;
});
it('PDF stale serialization and saved receipts cannot clean or replace a newer source', async () => {
  await open();
  const document = useDocumentStore.getState().doc;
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
  await useDocumentStore.getState().openBytes({ name: 'new-source.pdf', bytes: replacement });
  resolve(replacement);
  await rejected;
  expect(useDocumentStore.getState().doc).not.toBe(document);
});
it('PDF host disposal cancels pending saves and cannot reopen a released document', async () => {
  await open(xfaBytes());
  respond(false);
  useDocumentStore.getState().bump();
  const pending = handle!.save();
  const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  handle!.dispose();
  await rejected;
  expect(useXfaWarningStore.getState().state).toBeNull();
  expect(useDocumentStore.getState().doc).toBeNull();
  await expect(handle!.save()).rejects.toMatchObject({ name: 'AbortError' });
});

it('PDF Save As adopts its identity while retaining later edits and rejects foreign receipts', async () => {
  await open();
  const captured = await handle!.save();
  const newer = await createBlankDocument(2);
  await useDocumentStore.getState().replaceBytes(newer);
  useDocumentStore.getState().setDirty(true);
  const edited = useDocumentStore.getState().doc;
  saved({ ...captured, id: 'foreign-id', name: 'foreign.pdf', bytes: new Uint8Array([1]) });
  expect(useViewStore.getState().readingKey).toBe('source-id');
  saved({ ...captured, id: 'adopted-id', name: 'new-name.pdf' }, false);
  expect(useViewStore.getState().readingKey).toBe('adopted-id');
  expect(useDocumentStore.getState().file?.name).toBe('new-name.pdf');
  expect(useDocumentStore.getState().doc).toBe(edited);
  expect(useDocumentStore.getState().dirty).toBe(true);
  expect(useDocumentStore.getState().pages).toHaveLength(2);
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
  const original = useDocumentStore.getState().doc;
  useDocumentStore.getState().bump();
  resolve(candidate);
  await waitFor(() => expect(candidate.isDisposed).toBe(true));
  expect(useDocumentStore.getState().doc).toBe(original);
  expect(useDocumentStore.getState().dirty).toBe(true);
  expect(useDocumentStore.getState().file?.name).toBe('new-name.pdf');
});
it('PDF pending XFA confirmation is revoked by a source revision before serialization', async () => {
  await open(xfaBytes());
  respond(false);
  useDocumentStore.getState().bump();
  const serialize = vi.spyOn(session, 'currentDocumentBytes');
  const pending = handle!.save();
  const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  const token = useXfaWarningStore.getState().state!;
  useDocumentStore.getState().bump();
  useXfaWarningStore.getState().respond(token, true);
  await rejected;
  expect(serialize).not.toHaveBeenCalled();
  expect(useDocumentStore.getState().dirty).toBe(true);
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

function editDuringSerialization(count: number) {
  const real = session.currentDocumentBytes;
  const serialize = vi.spyOn(session, 'currentDocumentBytes');
  for (let i = 0; i < count; i++)
    serialize.mockImplementationOnce(async () => {
      const bytes = await real();
      useDocumentStore.getState().bump();
      return bytes;
    });
  return serialize;
}

it('PDF save retries once when an edit lands during serialization', async () => {
  await open();
  const serialize = editDuringSerialization(1);
  const file = await handle!.save();
  expect(file.bytes.length).toBeGreaterThan(0);
  expect(serialize).toHaveBeenCalledTimes(2);
});

it('PDF save reports a failure, not a cancel, when edits keep landing during serialization', async () => {
  await open();
  editDuringSerialization(2);
  const error = await handle!.save().then(
    () => null,
    (e: unknown) => e as Error,
  );
  expect(error?.name).not.toBe('AbortError');
  expect(error?.message).toBe('The PDF could not be saved. Your edits are still open.');
  expect(useDocumentStore.getState().dirty).toBe(true);
});

it('PDF generated files after password cancellation open a new tab and preserve the encrypted original', async () => {
  const encrypted = new Uint8Array(await readFile('tests/fixtures/encryption/AES-256.pdf'));
  const context = await open(encrypted);
  expect(useDocumentStore.getState().doc).toBeNull();
  expect(useUiStore.getState().passwordPrompt).not.toBeNull();
  useUiStore.getState().setPasswordPrompt(null);
  const generated = await imagesToPdf([
    { width: 1, height: 1, rgba: new Uint8Array([255, 0, 0, 255]) },
  ]);
  act(() => {
    expect(openGeneratedFile({ name: 'image.pdf', bytes: generated })).toBe(true);
  });
  const sourceSave = await handle!.save();
  expect(sourceSave.bytes).toEqual(encrypted);
  expect(sourceSave.id).toBe(context.file!.id);
  expect(context.openNew).toHaveBeenCalledOnce();
  const newFile = vi.mocked(context.openNew!).mock.calls[0]![0];
  expect(newFile.id).not.toBe(context.file!.id);
  expect(newFile.name).toBe('image.pdf');
  const output = await PdfDocument.open(newFile.bytes);
  expect(output.pageCount).toBe(1);
  output.dispose();
  expect(useDocumentStore.getState().doc).toBeNull();
  expect(context.onDirty).not.toHaveBeenCalled();
});
