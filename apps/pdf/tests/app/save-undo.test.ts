// SPDX-License-Identifier: Apache-2.0
// Undo across Save (docs/spec/pdf-parity-plan.md, "Acceptance (2026-10-11)", ‡).
import '../engine/helpers/pdfium';
import { readFileSync } from 'node:fs';
import { flushSync } from 'svelte';
import { unzipSync } from 'fflate';
import { waitFor } from '@testing-library/dom';
import { afterEach, expect, it, vi } from 'vitest';
import type { EditorContext, OfficeFile } from '@gladoffice/platform';
import { mountEditor, type PdfEditorHandle } from '@/web/index';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { viewStore } from '@/app/stores/viewStore';
import { editorStore, enterEditMode, isEditorAttached } from '@/app/editor/editorSession';
import { pageActions } from '@/app/document/pageActions';
import { undoEditorOp } from '@/app/document/runDocumentOp';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { countSignatures } from '@/engine/sign/verify';
import { createField, FIELD, readFields } from '@/engine/pdfium/forms';
import { formActions } from '@/app/forms/formActions';
import { makeFixture } from '../engine/helpers/fixtures';
import { createSelfSignedId, signDocument } from '@/engine/sign';
import type { OfficeConversion, OfficeConversionOptions } from '@/engine/convert/office';
import { recordToasts } from './toasts';

let toasts = recordToasts();

vi.mock('@/app/App.svelte', () => ({ default: () => ({}) }));
// The browser converter and its worker are not here; the Convert tab's own action still runs.
vi.mock('@/engine/convert/office', () => ({
  pdfToOffice: async (
    _bytes: Uint8Array,
    target: string,
    options: OfficeConversionOptions,
  ): Promise<OfficeConversion> => {
    options.onProgress?.(1, 2);
    options.onProgress?.(2, 2);
    const bytes = new TextEncoder().encode(`converted to ${target}`);
    return { bytes, scanned: false, asPictures: [] };
  },
}));
// Identity checks compare with ===: a failed toBe diff would walk into the PDFium module.

const ORIGINAL = new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf'));
const NOTICE =
  'Saved as a new revision of the signed PDF. Text and image edits made before saving can no longer be undone.';
const KEEPS =
  'A signed PDF is only added to: what you deleted since it was signed is still in the file.';

let handle: PdfEditorHandle | undefined;
afterEach(() => {
  flushSync(() => handle?.dispose());
  handle = undefined;
  toasts = recordToasts();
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
  handle = await mountEditor(document.createElement('div'), context);
}

/** Save through the host and report the shell's clean "saved" receipt. */
async function save(): Promise<OfficeFile> {
  const file = await handle!.save();
  flushSync(() =>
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
  expect(documentStore.getState().dirty).toBe(true);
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
  const document = documentStore.getState().doc;

  const first = await save();
  expect(await text(first.bytes)).toContain('lazy cat');
  expect(documentStore.getState().doc === document).toBe(true);
  expect(documentStore.getState().dirty).toBe(false);
  expect(documentStore.getState().file?.bytes).toEqual(first.bytes);
  expect(editorStore.history.canUndo).toBe(true);

  expect(await undoEditorOp()).toBe(true);
  expect(documentStore.getState().dirty).toBe(true);
  const second = await save();
  expect(await text(second.bytes)).toContain('lazy dog');
  expect(await text(second.bytes)).not.toContain('lazy cat');
  expect(documentStore.getState().dirty).toBe(false);
  expect(toasts).toEqual([]);
});

it('PDF Save during a running Undo waits for it and writes the undone document', async () => {
  await open(ORIGINAL);
  const rotation = async (bytes: Uint8Array) => {
    const doc = await PdfDocument.open(bytes);
    try {
      return doc.pageInfo(0).rotation;
    } finally {
      doc.dispose();
    }
  };
  expect(await pageActions.rotate([0], 1)).toBe(true);
  const openPdf = PdfDocument.open.bind(PdfDocument);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const held = vi.spyOn(PdfDocument, 'open').mockImplementationOnce(async (...args) => {
    await gate;
    return openPdf(...args);
  });
  const undone = undoEditorOp();
  await waitFor(() => expect(held).toHaveBeenCalled());
  const saving = handle!.save();
  await new Promise((resolve) => setTimeout(resolve, 20));
  release();
  expect(await undone).toBe(true);
  expect(await rotation((await saving).bytes)).toBe(0);
});

it('PDF Save while typing in a form field waits for the commit its blur starts, so the saved file has the value', async () => {
  const blank = await PdfDocument.open(await makeFixture('blank'));
  createField(blank, 0, {
    type: FIELD.TEXTFIELD,
    rect: { left: 72, bottom: 700, right: 300, top: 724 },
    name: 'name',
  });
  await open(blank.save());
  blank.dispose();
  const input = document.createElement('input');
  input.addEventListener('blur', () => void formActions.setValue(0, 0, 'Ada'));
  document.body.append(input);
  input.focus();

  const file = await save();
  input.remove();
  const saved = await PdfDocument.open(file.bytes);
  try {
    expect(readFields(saved, 0)[0]?.value).toBe('Ada');
  } finally {
    saved.dispose();
  }
});

it('PDF a field committed during a running Undo lands after it, and the save has it', async () => {
  const blank = await PdfDocument.open(await makeFixture('blank'));
  createField(blank, 0, {
    type: FIELD.TEXTFIELD,
    rect: { left: 72, bottom: 700, right: 300, top: 724 },
    name: 'name',
  });
  await open(blank.save());
  blank.dispose();
  expect(await pageActions.rotate([0], 1)).toBe(true);
  const openPdf = PdfDocument.open.bind(PdfDocument);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const held = vi.spyOn(PdfDocument, 'open').mockImplementationOnce(async (...args) => {
    await gate;
    return openPdf(...args);
  });
  const undone = undoEditorOp();
  await waitFor(() => expect(held).toHaveBeenCalled());
  const field = formActions.setValue(0, 0, 'Ada');
  const saving = handle!.save();
  await new Promise((resolve) => setTimeout(resolve, 20));
  release();
  expect(await Promise.all([undone, field])).toEqual([true, true]);
  const saved = await PdfDocument.open((await saving).bytes);
  try {
    expect(readFields(saved, 0)[0]?.value).toBe('Ada');
    expect(saved.pageInfo(0).rotation).toBe(0);
  } finally {
    saved.dispose();
  }
});

it('PDF Save of a signed document appends an incremental update, restarts the text history and says so', async () => {
  const original = await signed();
  await open(original);
  await editFox();
  const document = documentStore.getState().doc;

  const file = await save();
  expect(file.bytes.subarray(0, original.length)).toEqual(original);
  expect(await signatures(file.bytes)).toBe(1);
  expect(await text(file.bytes)).toContain('lazy cat');
  await waitFor(() => expect(documentStore.getState().doc === document).toBe(false));
  expect(documentStore.getState().dirty).toBe(false);
  expect(toasts.map((toast) => toast.text)).toEqual([`${NOTICE} ${KEEPS}`]);
  await waitFor(() => expect(isEditorAttached()).toBe(true));
  expect(editorStore.history.canUndo).toBe(false);
});

it('PDF Save of a signed document says that what was deleted stays in the file, without text history too', async () => {
  await open(await signed());
  const document = documentStore.getState().doc;
  expect(await pageActions.rotate([0], 1)).toBe(true);
  await save();
  await waitFor(() => expect(toasts.map((toast) => toast.text)).toEqual([KEEPS]));
  expect(documentStore.getState().doc === document).toBe(false);
});

it('PDF Save of an unsigned document says nothing of signed ones, without text history too', async () => {
  await open(ORIGINAL);
  const document = documentStore.getState().doc;
  expect(await pageActions.rotate([0], 1)).toBe(true);
  expect(isEditorAttached()).toBe(false);
  await save();
  await waitFor(() => expect(documentStore.getState().dirty).toBe(false));
  expect(documentStore.getState().doc === document).toBe(false);
  expect(toasts).toEqual([]);
});

it('PDF Save of a signed document without text history shows no notice', async () => {
  await open(await signed());
  await enterEditMode();
  const document = documentStore.getState().doc;
  await save();
  await waitFor(() => expect(documentStore.getState().doc === document).toBe(false));
  expect(toasts).toEqual([]);
});

it("the workspace control runs the PDF editor's own Undo and Redo and goes to a page", async () => {
  await open(ORIGINAL);
  await editFox();
  expect(await handle!.undo!()).toBe(true);
  expect(editorStore.history.canUndo).toBe(false);
  expect(await handle!.redo!()).toBe(true);
  expect(editorStore.history.canUndo).toBe(true);
  const pages = documentStore.getState().pages.length;
  expect(await handle!.navigate!({ page: pages })).toBe(true);
  expect(viewStore.getState().currentPage).toBe(pages - 1);
  expect(await handle!.navigate!({ page: pages + 1 })).toBe(false);
  expect(await handle!.navigate!({ slide: 1 })).toBe(false);
});

it("the workspace control exports the PDF through the Convert tab's own actions", async () => {
  await open(ORIGINAL);
  await editFox();
  const ids = handle!.exportFormats!().map((format) => format.id);
  expect(ids).toEqual(['docx', 'xlsx', 'pptx', 'images', 'jpeg', 'png', 'txt']);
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
  const pages = documentStore.getState().pages.length;
  viewStore.getState().goToPage(pages - 1);
  const png = await handle!.exportAs!('png');
  expect(png).toMatchObject({ name: `source-${pages}.png`, mimeType: 'image/png' });
  expect([...png.bytes.slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
  // every page: one PNG per page in a ZIP (a one-page PDF gives the PNG itself)
  const images = await handle!.exportAs!('images', { onProgress: progress });
  expect(images.name).toBe(pages > 1 ? 'source-images.zip' : 'source-1.png');
  expect(progress).toHaveBeenLastCalledWith({ done: pages, total: pages });
  // one real PNG per page, in page order
  const pngs: [string, Uint8Array][] =
    pages > 1 ? Object.entries(unzipSync(images.bytes)) : [[images.name, images.bytes]];
  expect(pngs.map(([name]) => name)).toEqual(
    Array.from({ length: pages }, (_, i) => `source-${i + 1}.png`),
  );
  for (const [, bytes] of pngs) {
    expect([...bytes.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(new DataView(bytes.buffer, bytes.byteOffset).getUint32(16)).toBeGreaterThan(0);
  }
  expect(documentStore.getState().dirty).toBe(true);
  // under another operation's busy overlay nothing starts
  uiStore.getState().setBusy('print');
  await expect(handle!.exportAs!('txt')).rejects.toMatchObject({ code: 'busy' });
  uiStore.getState().setBusy(null);
  await expect(handle!.exportAs!('pdf')).rejects.toMatchObject({ code: 'unsupported' });
});
