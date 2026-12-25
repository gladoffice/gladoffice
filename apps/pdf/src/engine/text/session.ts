// SPDX-License-Identifier: Apache-2.0
/**
 * Headless editing session: the glue between `PdfDocument`, the ported
 * `EditorDocument`/`EditorStore` and the save-time repairs. Used by the app's
 * edit mode and by the engine tests alike, so both go through one code path.
 */
import { PdfDocument } from '@/engine/pdfium/document';
import { EditorDocument } from '@/engine/text/model/EditorDocument';
import { EditorStore } from '@/engine/text/store/EditorStore';
import { PdfiumTextReader } from '@/engine/text/pdfium/PdfiumTextReader';
import { PdfiumSave } from '@/engine/text/pdfium/PdfiumSave';
import { prepareForEditing } from '@/engine/text/pdfdoc/prepareForEditing';
import { finishEdit, type RawSave } from '@/engine/pdfdoc/finish-save';
import type { PageSnapshot } from '@/engine/text/types';

export interface EditSession {
  pdf: PdfDocument;
  doc: EditorDocument;
  store: EditorStore;
  /** The bytes the document was opened from (after `prepareForEditing`). */
  prepared: Uint8Array;
}

/**
 * Apply the load-time repairs (multi-segment /Contents consolidation) and
 * return the bytes PDFium should open. Returns the same array when nothing
 * needed repairing.
 */
export async function prepareBytes(bytes: Uint8Array): Promise<Uint8Array> {
  return prepareForEditing(bytes);
}

/** Open bytes straight into an editing session (tests, batch tools). */
export async function openForEditing(bytes: Uint8Array, password?: string): Promise<EditSession> {
  const prepared = await prepareBytes(bytes);
  const pdf = await PdfDocument.open(prepared, password);
  return attachEditor(pdf, prepared);
}

export class EditorAttachmentSuperseded extends Error {
  constructor() {
    super('Editor attachment was superseded');
  }
}

/** Attach an editor to an already-open document (the app's viewer document). */
export async function attachEditor(
  pdf: PdfDocument,
  prepared: Uint8Array,
  store: EditorStore = new EditorStore(),
  initialDirty = false,
): Promise<EditSession> {
  const doc = EditorDocument.fromPdfDocument(pdf, prepared);
  try {
    await store.setDocument(doc, initialDirty);
  } catch (error) {
    if (store.document !== doc) doc.dispose();
    throw error;
  }
  if (store.document !== doc || pdf.isDisposed) throw new EditorAttachmentSuperseded();
  const snapshots: PageSnapshot[] = [];
  for (let i = 0; i < doc.pageCount; i++) {
    const page = doc.page(i);
    snapshots.push({
      pageIndex: i,
      width: page.width,
      height: page.height,
      dirty: false,
      revision: 0,
      runs: [],
      images: [],
      display: page.display.toData(),
    });
  }
  store.publishPages(snapshots);
  if (store.document !== doc || pdf.isDisposed) throw new EditorAttachmentSuperseded();
  return { pdf, doc, store, prepared };
}

function snapshotOf(doc: EditorDocument, index: number, previous: PageSnapshot): PageSnapshot {
  const page = doc.page(index);
  return {
    ...previous,
    revision: page.revision,
    dirty: page.dirty,
    runs: page.runs.map((r) => r.snapshot()),
    images: page.images.map((img) => img.snapshot()),
    annotations: page.annotations,
  };
}

/** Make sure a page's runs/images are read, publish it, and return its snapshot. */
export function readPage(store: EditorStore, index: number): PageSnapshot {
  const doc = store.document;
  if (!doc) throw new Error('no document');
  const page = doc.page(index);
  if (!page.loaded) PdfiumTextReader.populate(doc, page, store.groupingMode);
  const pages = store
    .getState()
    .pages.map((p) => (p.pageIndex === index ? snapshotOf(doc, index, p) : p));
  store.publishPages(pages);
  return pages[index]!;
}

/** Read every page that has not been read yet. */
export function readAllPages(store: EditorStore): PageSnapshot[] {
  const doc = store.document;
  if (!doc) throw new Error('no document');
  let any = false;
  for (const p of store.getState().pages) {
    const page = doc.page(p.pageIndex);
    if (page.loaded) continue;
    PdfiumTextReader.populate(doc, page, store.groupingMode);
    any = true;
  }
  if (any) {
    store.publishPages(store.getState().pages.map((p) => snapshotOf(doc, p.pageIndex, p)));
  }
  return store.getState().pages;
}

interface SerializeOptions {
  /**
   * Append a revision instead of rewriting the file. Defaults to true only for
   * signed documents: PDFium's incremental mode re-serialises every object, so
   * it roughly doubles the file, but it is the one way an existing signature
   * keeps covering the bytes it signed.
   */
  incremental?: boolean;
}

/**
 * Serialise the edited document. Untouched documents hand back the opened
 * bytes unchanged; edited ones are saved and the shading repair re-applied.
 */
export async function serialize(
  doc: EditorDocument,
  opts: SerializeOptions = {},
): Promise<Uint8Array> {
  const raw = rawEdit(doc, opts);
  return raw instanceof Uint8Array ? raw : finishEdit(raw);
}

/** The part of `serialize` that needs PDFium, or the opened bytes when nothing changed. */
export function rawEdit(doc: EditorDocument, opts: SerializeOptions = {}): RawSave | Uint8Array {
  if (documentIsPristine(doc)) return doc.openedBytes;
  const raw = PdfiumSave.raw(doc, opts.incremental ?? documentIsSigned(doc));
  // Must be read AFTER the write, which is what marks pages regenerated.
  const pages = doc.regeneratedPages();
  if (!pages.length || !doc.openedBytes.length) return raw;
  return { ...raw, shadings: { opened: doc.openedBytes, pages } };
}

function documentIsSigned(doc: EditorDocument): boolean {
  try {
    return doc.module.FPDF_GetSignatureCount(doc.docPtr) > 0;
  } catch {
    return false;
  }
}

/** True when no page's content stream was regenerated or is waiting to be. */
function documentIsPristine(doc: EditorDocument): boolean {
  if (doc.openedBytes.length === 0) return false;
  return doc.loadedPages().every((p) => !p.regenerated && !p.needsGenerateContent);
}
