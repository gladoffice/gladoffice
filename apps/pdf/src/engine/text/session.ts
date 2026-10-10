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
import { preserveShadings } from '@/engine/text/pdfdoc/passes/preserveShadings';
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
  const mutationLease = store.enterMutation();
  try {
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
  } finally {
    mutationLease?.release();
  }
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
  const mutationLease = store.enterMutation();
  try {
    const doc = store.document;
    if (!doc) throw new Error('no document');
    const page = doc.page(index);
    if (!page.loaded) PdfiumTextReader.populate(doc, page, store.groupingMode);
    const pages = store
      .getState()
      .pages.map((p) => (p.pageIndex === index ? snapshotOf(doc, index, p) : p));
    store.publishPages(pages);
    return pages[index]!;
  } finally {
    mutationLease?.release();
  }
}

/** Read every page that has not been read yet. */
export function readAllPages(store: EditorStore): PageSnapshot[] {
  const mutationLease = store.enterMutation();
  try {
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
  } finally {
    mutationLease?.release();
  }
}

export interface SerializeOptions {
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
  if (documentIsPristine(doc)) return doc.openedBytes;
  const incremental = opts.incremental ?? documentIsSigned(doc);
  let bytes = PdfiumSave.serialize(doc, { incremental });
  // Must be read AFTER serialize: serialize is what marks pages regenerated.
  const regenerated = doc.regeneratedPages();
  if (regenerated.length > 0 && doc.openedBytes.length > 0) {
    try {
      const repaired = await preserveShadings(bytes, doc.openedBytes, { pages: regenerated });
      if (repaired) bytes = repaired;
    } catch {
      /* the unrepaired save is still a correct save */
    }
  }
  return bytes;
}

export function documentIsSigned(doc: EditorDocument): boolean {
  try {
    return doc.module.FPDF_GetSignatureCount(doc.docPtr) > 0;
  } catch {
    return false;
  }
}

/** True when no page's content stream was regenerated or is waiting to be. */
export function documentIsPristine(doc: EditorDocument): boolean {
  if (doc.openedBytes.length === 0) return false;
  return doc.loadedPages().every((p) => !p.regenerated && !p.needsGenerateContent);
}
