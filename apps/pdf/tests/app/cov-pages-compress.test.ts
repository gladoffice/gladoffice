// SPDX-License-Identifier: Apache-2.0
// Compress with the real compressor (no mock): the saved file gets smaller, still opens with
// the same pages and text, the options act, and undo restores the original bytes.
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, waitFor } from '@testing-library/dom';
import { flushSync } from 'svelte';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { command } from './helpers/commands';
import CompressDialog from '@/app/components/dialogs/CompressDialog.svelte';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';
import { compressPdf } from '@/app/document/compress-action';
import { undoDocumentOp } from '@/app/document/runDocumentOp';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { uiStore } from '@/app/stores/uiStore';
import { PdfDocument } from '@/engine/pdfium/document';
import { createImageObject, generateContent, insertObject } from '@/engine/pdfium/objects';
import { readMetadata, writeMetadata } from '@/engine/pdfium/metadata';
import { createAnnotation, readAnnotations, ANNOT } from '@/engine/pdfium/annots';
import { extractPageText, FPDF_PAGEOBJ_IMAGE } from '@/engine/pdfium/text';
import { readI32, withAlloc } from '@/engine/pdfium/memory';
import { addDisplayedText, numberedPages } from '../engine/helpers/page-tools';
import { recordToasts } from './toasts';

let toasts = recordToasts();

/** Two text pages; page 1 also holds a 1200 px image drawn 2 in wide (600 dpi), a title and a note. */
async function heavyPdf(): Promise<Uint8Array> {
  const doc = await PdfDocument.open(await numberedPages(2));
  try {
    const size = 1200;
    const rgba = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      rgba[i * 4] = 200;
      rgba[i * 4 + 1] = (i % size) & 255;
      // grain, as a photo has: an even pattern is stored in less than its JPEG takes
      rgba[i * 4 + 2] = Math.imul(i, 0x9e3779b1) >>> 24;
      rgba[i * 4 + 3] = 255;
    }
    insertObject(
      doc,
      0,
      createImageObject(doc, 0, { rgba, width: size, height: size }, 20, 200, 144, 144),
    );
    generateContent(doc, 0);
    addDisplayedText(doc, 1, 'Keep this sentence', 20, 40);
    writeMetadata(doc, { title: 'Quarterly report', author: 'Writer' });
    createAnnotation(doc, 0, {
      subtype: ANNOT.SQUARE,
      name: 'note',
      contents: 'Square note',
      rect: { left: 20, bottom: 20, right: 80, top: 80 },
    });
    return doc.save();
  } finally {
    doc.dispose();
  }
}

async function read(bytes: Uint8Array) {
  const doc = await PdfDocument.open(bytes);
  try {
    return {
      pages: doc.pageCount,
      text: Array.from({ length: doc.pageCount }, (_, i) => extractPageText(doc, i).trim()),
      title: readMetadata(doc).title,
      annots: readAnnotations(doc, 0).length,
      image: imageWidth(doc),
    };
  } finally {
    doc.dispose();
  }
}

/** The pixel width of the image on page 1. */
function imageWidth(doc: PdfDocument): number {
  const m = doc.m;
  const page = doc.page(0);
  for (let i = 0; i < m.FPDFPage_CountObjects(page); i++) {
    const obj = m.FPDFPage_GetObject(page, i);
    if (m.FPDFPageObj_GetType(obj) !== FPDF_PAGEOBJ_IMAGE) continue;
    return withAlloc(m, 8, (ptr) =>
      m.FPDFImageObj_GetImagePixelSize(obj, ptr, ptr + 4) ? readI32(m, ptr) : 0,
    );
  }
  return 0;
}

let original: Uint8Array;
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  uiStore.setState({ busy: null, dialog: null });
  toasts = recordToasts();
  original = await heavyPdf();
  await documentStore.getState().openBytes({ name: 'heavy.pdf', bytes: original });
  historyStore.setState({ past: [], future: [] });
});
afterEach(async () => {
  await cleanupSvelte();
  documentStore.getState().close();
  vi.restoreAllMocks();
});

it('PDF Compress shrinks a real file, keeps pages, text, metadata and notes, and undo restores it', async () => {
  const before = await read(original);
  expect(before).toEqual({
    pages: 2,
    text: ['P01', expect.stringContaining('Keep this sentence')],
    title: 'Quarterly report',
    annots: 1,
    image: 1200,
  });
  const progress: number[] = [];
  expect(
    await compressPdf('medium', {
      removeMetadata: false,
      flattenAnnotations: false,
      onProgress: (done) => progress.push(done),
    }),
  ).toBe(true);
  const after = documentStore.getState().file!.bytes;
  expect(after.length).toBeLessThan(original.length / 2);
  // 2 in at 150 dpi
  expect(await read(after)).toEqual({ ...before, image: 300 });
  expect(documentStore.getState().dirty).toBe(true);
  expect(historyStore.getState().past).toHaveLength(1);
  expect(await undoDocumentOp()).toBe(true);
  expect(documentStore.getState().file!.bytes).toEqual(original);
});

it('PDF Compress presets resample to their resolution and the options remove metadata and flatten notes', async () => {
  expect(await compressPdf('high', { removeMetadata: false, flattenAnnotations: false })).toBe(
    true,
  );
  const high = documentStore.getState().file!.bytes;
  expect(high.length).toBeLessThan(original.length / 2);
  // 2 in at 300 dpi; title and note kept without the options
  expect(await read(high)).toMatchObject({ image: 600, title: 'Quarterly report', annots: 1 });
  expect(await undoDocumentOp()).toBe(true);
  expect(await compressPdf('low', { removeMetadata: true, flattenAnnotations: true })).toBe(true);
  const low = documentStore.getState().file!.bytes;
  expect(low.length).toBeLessThan(original.length / 2);
  // 2 in at 96 dpi
  expect(await read(low)).toEqual({
    image: 192,
    pages: 2,
    text: ['P01', expect.stringContaining('Keep this sentence')],
    title: '',
    annots: 0,
  });
});

it('PDF Compress dialog applies the chosen preset and option and reports both sizes', async () => {
  const onClose = vi.fn();
  const view = renderSvelte(CompressDialog, { onClose });
  expect(view.getByText(/Current size: [\d.]+ [KM]B/)).toBeInTheDocument();
  fireEvent.click(command('dialog.compress.low'));
  fireEvent.click(command('dialog.compress.removeMetadata'));
  flushSync();
  fireEvent.click(command('dialog.compress'));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  const after = documentStore.getState().file!.bytes;
  expect(after.length).toBeLessThan(original.length / 2);
  const result = await read(after);
  expect(result.title).toBe('');
  expect(result.annots).toBe(1);
  expect(result.image).toBe(192);
  expect(toasts.at(-1)).toMatchObject({
    kind: 'success',
    text: expect.stringMatching(/^Compressed: [\d.]+ MB → \d+ KB$/),
  });
});
