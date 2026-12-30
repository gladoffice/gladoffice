// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { splitContentPdf } from '../engine/text/pdfFixtures';
import { heapU8 } from '@/engine/pdfium/memory';
import { encryptFixture, makeFixture } from '../engine/helpers/fixtures';
import { initI18n, t } from '@/app/i18n.svelte';
import { addFilesActions } from '@/app/add-files/actions';
import { buildPdf, preparePieces } from '@/app/add-files/build';
import {
  addBlank,
  addFiles,
  DEFAULT_OPTIONS,
  updateEntry,
  type FileEntry,
} from '@/app/add-files/model';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { uiStore } from '@/app/stores/uiStore';
import { readBookmarks, writeBookmarks, type Bookmark } from '@/engine/pdfium/bookmarks';
import { PdfDocument } from '@/engine/pdfium/document';
import { insertBlankPage } from '@/engine/pdfium/pages';
import {
  ALL_PERMISSIONS,
  encryptDocument,
  isEncrypted,
  PERMISSION,
} from '@/engine/pdfium/security';
import { createSelfSignedId, signDocument } from '@/engine/sign';
import { setPlatform, type Platform } from '@/platform';
import { recordToasts } from './toasts';

beforeAll(() => initI18n());
afterEach(() => documentStore.getState().close());

const platform = (extra: Partial<Platform> = {}): Platform => ({
  openFiles: async () => [],
  saveAs: async () => ({ ok: true }),
  openExternal: async () => {},
  ...extra,
});

it('Combine reads the input files without keeping a second copy in PDFium', async () => {
  const bytes = splitContentPdf(Array(32).fill('q Q\n'.repeat(131072)));
  const first = { name: 'first.pdf', bytes };
  await documentStore.getState().openBytes(first);
  const file = await addFilesActions.fromFiles([first, { name: 'second.pdf', bytes }]);
  const combined = await PdfDocument.open(file!.bytes);
  expect(combined.pageCount).toBe(2);
  combined.dispose();
  const original = documentStore.getState().doc!;
  expect(original.pageCount).toBe(1);
  expect(heapU8(original.m).length).toBeLessThan(64 * 2 ** 20);
  expect(new TextDecoder().decode(file!.bytes.subarray(-2048))).not.toContain('00001 f');
});

it('PDF add-files build keeps the list order, ranges and blank pages in a new PDF', async () => {
  let entries = addFiles(
    [],
    [
      { name: 'two.pdf', bytes: await makeFixture('two-pages') },
      { name: 'text.pdf', bytes: await makeFixture('text') },
    ],
  ).entries;
  entries = updateEntry<FileEntry>(entries, entries[0]!.id, { range: '2' });
  entries = addBlank(entries, 2, 'letter');
  const bytes = await buildPdf(await preparePieces(entries, DEFAULT_OPTIONS));
  const doc = await PdfDocument.open(bytes);
  try {
    expect(doc.pageCount).toBe(4);
    // page 2 of two.pdf is landscape, then text.pdf, then two Letter pages
    expect(doc.pageInfo(0).width).toBe(842);
    expect(doc.pageInfo(1).width).toBe(595);
    expect(doc.pageInfo(2).width).toBe(612);
    expect(doc.pageInfo(3).height).toBe(792);
  } finally {
    doc.dispose();
  }
});

it('PDF add-files build names the file that fails and sends Office files to the shell', async () => {
  const convertToPdf = vi.fn(async () => makeFixture('two-pages'));
  setPlatform(platform({ convertToPdf }));
  const entries = addFiles([], [{ name: 'report.docx', bytes: new Uint8Array([1, 2]) }]).entries;
  const pieces = await preparePieces(entries, DEFAULT_OPTIONS);
  expect(convertToPdf).toHaveBeenCalledWith(
    { name: 'report.docx', bytes: new Uint8Array([1, 2]) },
    {},
  );
  expect(pieces).toEqual([expect.objectContaining({ type: 'pdf', name: 'report.docx' })]);

  setPlatform(platform());
  await expect(preparePieces(entries, DEFAULT_OPTIONS)).rejects.toThrow(/report\.docx/);
  const broken = addFiles([], [{ name: 'broken.pdf', bytes: new Uint8Array([1, 2, 3]) }]).entries;
  await expect(preparePieces(broken, DEFAULT_OPTIONS)).rejects.toThrow(/broken\.pdf/);
  const locked = addFiles(
    [],
    [{ name: 'locked.pdf', bytes: await encryptFixture(await makeFixture('blank'), 'u', 'o') }],
  ).entries;
  await expect(preparePieces(locked, DEFAULT_OPTIONS)).rejects.toThrow(/locked\.pdf/);
  const opened = updateEntry<FileEntry>(locked, locked[0]!.id, { password: 'u' });
  expect(await preparePieces(opened, DEFAULT_OPTIONS)).toHaveLength(1);
});

const leaf = (title: string, pageIndex: number) => ({ title, pageIndex, y: 400, children: [] });
const site = { title: 'Site', pageIndex: null, uri: 'https://example.com/', children: [] };

/** Three pages with these bookmarks: a title over two chapters, and a link. */
async function bookmarked(
  list: Bookmark[] = [{ ...leaf('One', 0), children: [leaf('Two', 1), leaf('Three', 2)] }, site],
): Promise<Uint8Array> {
  const doc = await PdfDocument.open(await makeFixture('two-pages'));
  insertBlankPage(doc, 2, { width: 300, height: 500 });
  writeBookmarks(doc, list);
  const bytes = doc.save();
  doc.dispose();
  return bytes;
}
async function outline(bytes: Uint8Array) {
  const doc = await PdfDocument.open(bytes);
  const list = readBookmarks(doc);
  doc.dispose();
  return list;
}

it("combined files keep their bookmarks, each file's under its name", async () => {
  const bytes = await bookmarked();
  const plain = await makeFixture('text');
  const made = await buildPdf([
    { type: 'pdf', name: 'plain.pdf', bytes: plain },
    { type: 'pdf', name: 'contract.v2.pdf', bytes },
    { type: 'blank', count: 1, size: { width: 300, height: 500 } },
    { type: 'pdf', name: 'tax.docx', bytes, indices: [2, 1] },
  ]);
  expect(await outline(made)).toMatchObject([
    {
      title: 'contract.v2',
      pageIndex: 1,
      children: [{ ...leaf('One', 1), children: [leaf('Two', 2), leaf('Three', 3)] }, site],
    },
    {
      title: 'tax',
      pageIndex: 5,
      children: [{ title: 'One', pageIndex: null, children: [leaf('Two', 6), leaf('Three', 5)] }],
    },
  ]);
  expect(await outline(await buildPdf([{ type: 'pdf', name: 'a.pdf', bytes: plain }]))).toEqual([]);
});

it('inserted pages bring their bookmarks, to the place of the pages, and the others stay', async () => {
  setPlatform(platform());
  const bytes = await bookmarked();
  const plain = await bookmarked([leaf('First', 0), site, leaf('Second', 1), leaf('Third', 2)]);
  const { id } = await createSelfSignedId({ name: 'Ann', password: 'x' });
  for (const [open, password] of [
    [plain],
    [await encryptFixture(plain, 'reader', 'owner'), 'reader'],
    [await signDocument(plain, { id, pageIndex: 0 })],
  ] as const) {
    await documentStore.getState().openBytes({ name: 'open.pdf', bytes: open }, password);
    const entries = addFiles([], [{ name: 'more.pdf', bytes }]).entries;
    expect(await addFilesActions.insert(entries, DEFAULT_OPTIONS, { at: 'after', page: 1 })).toBe(
      true,
    );
    expect(readBookmarks(documentStore.getState().doc!)).toMatchObject([
      leaf('First', 0),
      site,
      {
        title: 'more',
        pageIndex: 1,
        children: [{ ...leaf('One', 1), children: [leaf('Two', 2), leaf('Three', 3)] }, site],
      },
      leaf('Second', 4),
      leaf('Third', 5),
    ]);
  }
});

it('PDF add-files build says a HEIC needs a browser that decodes HEVC', async () => {
  setPlatform(platform());
  const { readFileSync, existsSync } = await import('node:fs');
  const { join } = await import('node:path');
  // the image editor's own fixture, from the app's folder or the repository's
  const path = ['../../packages', 'packages']
    .map((root) => join(process.cwd(), root, 'image-editor/tests/fixtures/tiny.heic'))
    .find((candidate) => existsSync(candidate))!;
  const heic = new Uint8Array(readFileSync(path));
  const entries = addFiles([], [{ name: 'photo.heic', bytes: heic }]).entries;
  // no VideoDecoder here, as in a browser without HEVC: the reason names HEIC, not a generic failure
  await expect(preparePieces(entries, DEFAULT_OPTIONS)).rejects.toThrow(
    "Couldn't add photo.heic. This browser cannot open HEIC images.",
  );
});

it("PDF Insert adds other files' pages to a password-protected document and keeps its password", async () => {
  setPlatform(platform());
  const bytes = await encryptFixture(await makeFixture('two-pages'), 'reader', 'owner');
  await documentStore.getState().openBytes({ name: 'protected.pdf', bytes }, 'reader');
  const entries = addBlank(
    addFiles([], [{ name: 'more.pdf', bytes: await makeFixture('text') }]).entries,
    1,
    'current',
  );
  expect(await addFilesActions.insert(entries, DEFAULT_OPTIONS, { at: 'after', page: 1 })).toBe(
    true,
  );
  const state = documentStore.getState();
  expect(state.doc!.pageCount).toBe(4);
  // the new pages follow page 1; the blank one has the current page's size
  expect(state.pages.map((page) => page.width)).toEqual([595, 595, 595, 842]);
  expect(isEncrypted(state.doc!)).toBe(true);
  expect(historyStore.getState().past).toHaveLength(1);
  expect(uiStore.getState().busy).toBeNull();
});

async function noCopyPdf(denied: number = PERMISSION.COPY): Promise<Uint8Array> {
  const doc = await PdfDocument.open(await makeFixture('text'));
  try {
    encryptDocument(doc, {
      userPassword: '',
      ownerPassword: 'owner',
      permissions: ALL_PERMISSIONS & ~denied,
    });
    return doc.save();
  } finally {
    doc.dispose();
  }
}

it('PDF add-files build refuses a PDF that does not allow copying, naming it, unless the owner password is given', async () => {
  setPlatform(platform());
  const entries = addFiles([], [{ name: 'locked.pdf', bytes: await noCopyPdf() }]).entries;
  await expect(preparePieces(entries, DEFAULT_OPTIONS)).rejects.toThrow(
    t('addFiles.error.file', { name: 'locked.pdf', reason: t('dialogs.error.copyNotAllowed') }),
  );
  const owner = updateEntry<FileEntry>(entries, entries[0]!.id, { password: 'owner' });
  expect(await preparePieces(owner, DEFAULT_OPTIONS)).toHaveLength(1);
});

it('PDF Insert refuses pages of a PDF that does not allow copying and leaves the document as it was', async () => {
  setPlatform(platform());
  await documentStore
    .getState()
    .openBytes({ name: 'open.pdf', bytes: await makeFixture('two-pages') });
  const before = documentStore.getState().file!.bytes;
  const entries = addFiles([], [{ name: 'locked.pdf', bytes: await noCopyPdf() }]).entries;
  expect(await addFilesActions.insert(entries, DEFAULT_OPTIONS, { at: 'end' })).toBe(false);
  expect(uiStore.getState().errorDialog?.message).toContain(t('dialogs.error.copyNotAllowed'));
  expect(documentStore.getState().file!.bytes).toBe(before);
  expect(historyStore.getState().past).toHaveLength(0);
  uiStore.getState().clearError();
});

it('PDF Insert refuses a document that forbids changes, before any file is converted, and Create still works', async () => {
  const convertToPdf = vi.fn(async () => makeFixture('two-pages'));
  const openNew = vi.fn(() => true);
  setPlatform(platform({ convertToPdf, openNew }));
  const bytes = await noCopyPdf(PERMISSION.MODIFY | PERMISSION.ASSEMBLE);
  await documentStore.getState().openBytes({ name: 'locked.pdf', bytes });
  const before = documentStore.getState().file!.bytes;
  const toasts = recordToasts();
  const files = [{ name: 'report.docx', bytes: new Uint8Array([1, 2]) }];
  expect(await addFilesActions.insertDropped(files, { at: 'end' })).toBe(false);
  expect(convertToPdf).not.toHaveBeenCalled();
  expect(documentStore.getState().file!.bytes).toBe(before);
  expect(toasts.map((toast) => toast.text)).toEqual([t('protect.alreadyEncrypted')]);
  expect(await addFilesActions.create(addFiles([], files).entries, DEFAULT_OPTIONS)).toBe(true);
  expect(openNew).toHaveBeenCalledOnce();
});
