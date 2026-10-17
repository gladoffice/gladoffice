// SPDX-License-Identifier: Apache-2.0
// Undo across Save (docs/spec/pdf-parity-plan.md, "Acceptance (2026-10-11)", ‡).
import '../engine/helpers/pdfium';
import { readFileSync } from 'node:fs';
import { act, cleanup, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { EditorContext, OfficeFile } from '@gladoffice/platform';
import { mountEditor, type PdfEditorHandle } from '@/web/index';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { useViewStore } from '@/app/stores/viewStore';
import { editorStore, enterEditMode, isEditorAttached } from '@/app/editor/editorSession';
import { undoEditorOp } from '@/app/document/runDocumentOp';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { countSignatures } from '@/engine/sign/verify';
import { createSelfSignedId, signDocument } from '@/engine/sign';

vi.mock('@/app/App', () => ({ App: () => null }));
// The browser converter and its worker are not here; the Convert tab's own action still runs.
vi.mock('@/engine/convert/office', () => ({
  pdfToOffice: async (
    _bytes: Uint8Array,
    target: string,
    options: { onProgress?: (page: number, total: number) => void },
  ) => {
    options.onProgress?.(1, 2);
    options.onProgress?.(2, 2);
    return { bytes: new TextEncoder().encode(`converted to ${target}`), scanned: false };
  },
}));
// Identity checks compare with ===: a failed toBe diff would walk into the PDFium module.

const ORIGINAL = new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf'));
const NOTICE =
  'Saved as a new revision of the signed PDF. Text and image edits made before saving can no longer be undone.';

let handle: PdfEditorHandle | undefined;
afterEach(() => {
  cleanup();
  act(() => handle?.dispose());
  handle = undefined;
  useUiStore.setState({ toasts: [] });
  vi.restoreAllMocks();
  localStorage.clear();
});

async function open(bytes: Uint8Array) {
  const file: OfficeFile = {
    id: 'source-id',
    name: 'source.pdf',
    bytes,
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
}

/** Save through the host and report the shell's clean "saved" receipt. */
async function save(): Promise<OfficeFile> {
  const file = await handle!.save();
  act(() =>
    window.dispatchEvent(
      new CustomEvent('gladoffice-save-complete', { detail: { file, clean: true } }),
    ),
  );
  return file;
}

async function editFox() {
  await enterEditMode();
  expect(isEditorAttached()).toBe(true);
  const fox = readPage(editorStore, 0).runs.find((run) => run.text.includes('lazy dog'))!;
  editorStore.dispatch(
    new EditTextCommand({ pageIndex: 0, runId: fox.id, nextText: fox.text.replace('dog', 'cat') }),
  );
  expect(useDocumentStore.getState().dirty).toBe(true);
}

async function text(bytes: Uint8Array): Promise<string> {
  const doc = await PdfDocument.open(bytes);
  try {
    return extractPageText(doc, 0);
  } finally {
    doc.dispose();
  }
}

async function signatures(bytes: Uint8Array): Promise<number> {
  const doc = await PdfDocument.open(bytes);
  try {
    return countSignatures(doc);
  } finally {
    doc.dispose();
  }
}

async function signed(): Promise<Uint8Array> {
  const { id } = await createSelfSignedId({
    name: 'Test Signer',
    email: 'signer@example.com',
    password: 'pw',
    days: 30,
  });
  return signDocument(ORIGINAL, { id, pageIndex: 0 });
}

it('PDF Save keeps the text history of an unsigned document so Undo after Save restores the text and the next Save writes it', async () => {
  await open(ORIGINAL);
  await editFox();
  const document = useDocumentStore.getState().doc;

  const first = await save();
  expect(await text(first.bytes)).toContain('lazy cat');
  expect(useDocumentStore.getState().doc === document).toBe(true);
  expect(useDocumentStore.getState().dirty).toBe(false);
  expect(useDocumentStore.getState().file?.bytes).toEqual(first.bytes);
  expect(editorStore.history.canUndo).toBe(true);

  expect(await undoEditorOp()).toBe(true);
  expect(useDocumentStore.getState().dirty).toBe(true);
  const second = await save();
  expect(await text(second.bytes)).toContain('lazy dog');
  expect(await text(second.bytes)).not.toContain('lazy cat');
  expect(useDocumentStore.getState().dirty).toBe(false);
  expect(useUiStore.getState().toasts).toEqual([]);
});

it('PDF Save of a signed document appends an incremental update, restarts the text history and says so', async () => {
  const original = await signed();
  await open(original);
  await editFox();
  const document = useDocumentStore.getState().doc;

  const file = await save();
  expect(file.bytes.subarray(0, original.length)).toEqual(original);
  expect(await signatures(file.bytes)).toBe(1);
  expect(await text(file.bytes)).toContain('lazy cat');
  await waitFor(() => expect(useDocumentStore.getState().doc === document).toBe(false));
  expect(useDocumentStore.getState().dirty).toBe(false);
  expect(useUiStore.getState().toasts.map((toast) => toast.message)).toEqual([NOTICE]);
  await waitFor(() => expect(isEditorAttached()).toBe(true));
  expect(editorStore.history.canUndo).toBe(false);
});

it('PDF Save of a signed document without text history shows no notice', async () => {
  await open(await signed());
  await enterEditMode();
  const document = useDocumentStore.getState().doc;
  await save();
  await waitFor(() => expect(useDocumentStore.getState().doc === document).toBe(false));
  expect(useUiStore.getState().toasts).toEqual([]);
});

it("the workspace control runs the PDF editor's own Undo and Redo and goes to a page", async () => {
  await open(ORIGINAL);
  await editFox();
  expect(await handle!.undo!()).toBe(true);
  expect(editorStore.history.canUndo).toBe(false);
  expect(await handle!.redo!()).toBe(true);
  expect(editorStore.history.canUndo).toBe(true);
  const pages = useDocumentStore.getState().pages.length;
  expect(await handle!.navigate!({ page: pages })).toBe(true);
  expect(useViewStore.getState().currentPage).toBe(pages - 1);
  expect(await handle!.navigate!({ page: pages + 1 })).toBe(false);
  expect(await handle!.navigate!({ slide: 1 })).toBe(false);
});

it("the workspace control exports the PDF through the Convert tab's own actions", async () => {
  await open(ORIGINAL);
  await editFox();
  const ids = handle!.exportFormats!().map((format) => format.id);
  expect(ids).toEqual(['docx', 'xlsx', 'pptx', 'images', 'png', 'txt']);
  // the text with the unsaved edit, handed back instead of saved
  const txt = await handle!.exportAs!('txt');
  expect(txt).toMatchObject({ name: 'source.txt', mimeType: 'text/plain' });
  expect(new TextDecoder().decode(txt.bytes)).toContain('lazy cat');
  const progress = vi.fn();
  const docx = await handle!.exportAs!('docx', { onProgress: progress });
  expect(docx.name).toBe('source.docx');
  expect(new TextDecoder().decode(docx.bytes)).toBe('converted to docx');
  expect(progress.mock.calls).toEqual([[{ done: 1, total: 2 }], [{ done: 2, total: 2 }]]);
  // the current page as a PNG
  const pages = useDocumentStore.getState().pages.length;
  useViewStore.getState().goToPage(pages - 1);
  const png = await handle!.exportAs!('png');
  expect(png).toMatchObject({ name: `source-${pages}.png`, mimeType: 'image/png' });
  expect([...png.bytes.slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
  // every page: one PNG per page in a ZIP (a one-page PDF gives the PNG itself)
  const images = await handle!.exportAs!('images', { onProgress: progress });
  expect(images.name).toBe(pages > 1 ? 'source-images.zip' : 'source-1.png');
  expect(progress).toHaveBeenLastCalledWith({ done: pages, total: pages });
  expect(useDocumentStore.getState().dirty).toBe(true);
  // under another operation's busy overlay nothing starts
  useUiStore.getState().setBusy('print');
  await expect(handle!.exportAs!('txt')).rejects.toMatchObject({ code: 'busy' });
  useUiStore.getState().setBusy(null);
  await expect(handle!.exportAs!('pdf')).rejects.toMatchObject({ code: 'unsupported' });
});
