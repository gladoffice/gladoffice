// SPDX-License-Identifier: Apache-2.0
/** Page-level operations on an open document (all in place). */
import { closeXrefGaps } from './xref';
import { PdfError } from '../errors';
import { PdfDocument } from './document';
import { readF32, withAlloc, writeI32 } from './memory';
import { readMetadata, writeMetadata } from './metadata';
import { FULL, writeDocument } from './write';
import { assertCopyAllowed, isEncrypted } from './security';
import { ANNOT } from './annots';
import {
  addBookmark,
  bookmarksOfPages,
  moveBookmarks,
  readBookmarks,
  writeBookmarks,
  type Bookmark,
} from './bookmarks';
import { allFields, flattenForms, readFields } from './forms';
import { countSignatures } from './signatures';
import { readCanonicalPdf, type CanonicalPdf } from '../pdfdoc/compact';
import { withCopiedFields, type CopiedObjects } from '../pdfdoc/form-copy';
import { finishOutline } from '../pdfdoc/outline';
import { copyLabels, keepLabels, labelNames, withLabels } from '../pdfdoc/page-labels';
import { withoutDeleted } from '../pdfdoc/scrub';
import { mendLinks, moveLinks, type CopiedPlace } from './links';

interface Box {
  left: number;
  bottom: number;
  right: number;
  top: number;
}

function assertIndex(doc: PdfDocument, index: number): void {
  if (index < 0 || index >= doc.pageCount) {
    throw new PdfError('INVALID_ARGUMENT', `Page index ${index} out of range`);
  }
}

/** Insert an empty page at `index` (0..pageCount). */
export function insertBlankPage(
  doc: PdfDocument,
  index: number,
  size: { width: number; height: number },
): void {
  if (index < 0 || index > doc.pageCount) {
    throw new PdfError('INVALID_ARGUMENT', `Insert index ${index} out of range`);
  }
  keepLabels(doc);
  doc.releaseAllPages();
  const page = doc.m.FPDFPage_New(doc.handle, index, size.width, size.height);
  if (!page) throw new PdfError('INTERNAL', 'FPDFPage_New failed');
  doc.m.FPDFPage_GenerateContent(page);
  doc.m.FPDF_ClosePage(page);
  doc.invalidatePageInfo();
}

/** Delete pages, with the form fields only they show; indices refer to the document before the call. */
export function deletePages(doc: PdfDocument, indices: number[]): void {
  const unique = [...new Set(indices)].sort((a, b) => b - a);
  for (const i of unique) assertIndex(doc, i);
  if (unique.length >= doc.pageCount) {
    throw new PdfError('INVALID_ARGUMENT', 'A document must keep at least one page');
  }
  const m = doc.m;
  const widgets: number[] = [];
  for (const i of hasForm(doc) ? unique : [])
    for (let k = m.EPDFPage_GetAnnotCountRaw(doc.handle, i) - 1; k >= 0; k--) {
      const annot = m.EPDFPage_GetAnnotRaw(doc.handle, i, k);
      if (!annot) continue;
      if (m.FPDFAnnot_GetSubtype(annot) === ANNOT.WIDGET)
        widgets.push(m.EPDFAnnot_GetObjectNumber(annot));
      m.FPDFPage_CloseAnnot(annot);
    }
  doc.dropWidgets(widgets);
  const gone = new Map(unique.map((i) => [i, null]));
  moveBookmarks(doc, gone);
  moveLinks(doc, gone);
  keepLabels(doc);
  doc.releaseAllPages();
  for (const i of unique) m.FPDFPage_Delete(doc.handle, i);
  doc.scrub.deleted = true;
  doc.invalidatePageInfo();
}

/** Rotate pages by `quarterTurns` (positive = clockwise) relative to their current rotation. */
export function rotatePages(doc: PdfDocument, indices: number[], quarterTurns: number): void {
  for (const i of indices) {
    assertIndex(doc, i);
    const page = doc.page(i);
    const current = doc.m.FPDFPage_GetRotation(page);
    doc.m.FPDFPage_SetRotation(page, (((current + quarterTurns) % 4) + 4) % 4);
    doc.releasePage(i);
    doc.invalidatePageInfo(i);
  }
}

/** PDFium copies a table of resources that pages share whole, with the pictures of the others. */
const leavesOut = (src: PdfDocument, list: number[]) => new Set(list).size < src.pageCount;

/** Copy pages of `src`, which must stay open as long as `doc` when they have annotations. */
export function importPages(
  doc: PdfDocument,
  src: PdfDocument,
  insertIndex: number,
  list: number[],
  copied?: CopiedPlace,
): number {
  if (insertIndex < 0 || insertIndex > doc.pageCount) {
    throw new PdfError('INVALID_ARGUMENT', `Insert index ${insertIndex} out of range`);
  }
  for (const i of list) {
    if (i < 0 || i >= src.pageCount)
      throw new PdfError('INVALID_ARGUMENT', `Source page ${i} out of range`);
  }
  if (list.length === 0) return 0;
  // FPDF_ImportPagesByIndex overwrites the destination's Producer with "PDFium".
  const { producer } = readMetadata(doc);
  const labelCopies = copyLabels(doc, src, list);
  doc.releaseAllPages();
  const ok = withAlloc(doc.m, list.length * 4, (ptr) => {
    list.forEach((v, k) => writeI32(doc.m, ptr + k * 4, v));
    return doc.m.FPDF_ImportPagesByIndex(doc.handle, src.handle, ptr, list.length, insertIndex);
  });
  writeMetadata(doc, { producer });
  if (!ok) throw new PdfError('INTERNAL', 'FPDF_ImportPagesByIndex failed');
  if (src !== doc && leavesOut(src, list)) doc.scrub.deleted = true;
  labelCopies(insertIndex);
  doc.invalidatePageInfo();
  mendLinks(doc, src, list, insertIndex, copied);
  return list.length;
}

/**
 * Import pages of another PDF at `insertIndex` (Insert pages from file, Replace pages,
 * Combine), `indices` or all, with their form fields (pdf-page-tools.md, Form fields in added
 * pages). Its copy permission must allow it. With the `name` of the file its bookmarks come too,
 * under one of that name. Returns how many pages were inserted.
 */
export async function importFilePages(
  doc: PdfDocument,
  source: Uint8Array,
  insertIndex: number,
  indices?: number[],
  password?: string,
  name?: string,
): Promise<number> {
  const src = await PdfDocument.open(source, password);
  let kept = false;
  try {
    assertCopyAllowed(src);
    // a signed file grows by a revision, which cannot take fields in, and an encrypted one is not
    // read for it: the answers stay as text
    const signed = countSignatures(doc);
    if (hasForm(src) && (signed || isEncrypted(doc))) await flattenForms(src);
    // Only the incoming pages can be rewritten before an incremental save.
    if (signed && indices?.length && leavesOut(src, indices))
      return importFilePages(
        doc,
        await extractPages(src, indices),
        insertIndex,
        undefined,
        undefined,
        name,
      );
    const list = indices ?? Array.from({ length: src.pageCount }, (_, i) => i);
    const count = importPages(doc, src, insertIndex, list);
    if (signed) linkPopups(doc, src, list, insertIndex);
    const whole = !indices || !leavesOut(src, list);
    const children = name ? bookmarksOfPages(readBookmarks(src), list, insertIndex, whole) : [];
    if (children.length) {
      const title = name!.replace(/^.*[\\/]|\.[^.\\/]+$/g, '');
      addBookmark(doc, { title, pageIndex: insertIndex, children }, count);
    }
    const m = doc.m;
    // only annotations refer back to their file: scans and plain pages free its memory now
    if (list.some((i) => m.EPDFPage_GetAnnotCountRaw(src.handle, i) > 0)) {
      doc.keepSource(src, copiedObjects(doc, src, list, insertIndex));
      kept = true;
    }
    return count;
  } finally {
    if (!kept) src.dispose();
  }
}

/** What `importPages` has just copied to `at`; later, annotations change places. */
function copiedObjects(
  { m, handle }: PdfDocument,
  src: PdfDocument,
  list: number[],
  at: number,
): CopiedObjects {
  const annots: CopiedObjects['annots'] = [];
  list.forEach((page, k) => {
    for (let i = m.EPDFPage_GetAnnotCountRaw(src.handle, page) - 1; i >= 0; i--) {
      const pair = [
        m.EPDFPage_GetAnnotRaw(src.handle, page, i),
        m.EPDFPage_GetAnnotRaw(handle, at + k, i),
      ];
      const [from, to] = pair.map((annot) => (annot ? m.EPDFAnnot_GetObjectNumber(annot) : 0));
      // one written inside its page's list is no object
      if (from! > 0 && to! > 0) annots.push([from!, to!]);
      for (const annot of pair) if (annot) m.FPDFPage_CloseAnnot(annot);
    }
  });
  const pages = list.map((_, k) => m.EPDFDoc_GetPageObjectNumberByIndex(handle, at + k));
  return { pages, annots: annots.reverse() };
}

/**
 * The window of a copied comment names its comment: PDFium leaves it the number the comment had in
 * its own file, and only a full save mends that (form-copy.ts).
 */
function linkPopups(doc: PdfDocument, src: PdfDocument, list: number[], at: number): void {
  const m = doc.m;
  list.forEach((index, k) => {
    const from = src.page(index);
    const to = doc.page(at + k);
    for (let i = m.FPDFPage_GetAnnotCount(from) - 1; i >= 0; i--) {
      const popup = m.FPDFPage_GetAnnot(from, i);
      const isPopup = m.FPDFAnnot_GetSubtype(popup) === ANNOT.POPUP;
      const note = isPopup ? m.FPDFAnnot_GetLinkedAnnot(popup, 'Parent') : 0;
      if (note) {
        const window = m.FPDFPage_GetAnnot(to, i);
        const parent = m.FPDFPage_GetAnnot(to, m.FPDFPage_GetAnnotIndex(from, note));
        if (window && parent) m.EPDFAnnot_SetLinkedAnnot(window, 'Parent', parent);
        for (const annot of [window, parent, note]) m.FPDFPage_CloseAnnot(annot);
      }
      m.FPDFPage_CloseAnnot(popup);
    }
  });
}

/** Insert `count` empty pages of `size` at `index`. */
export function insertBlankPages(
  doc: PdfDocument,
  index: number,
  count: number,
  size: { width: number; height: number },
): void {
  for (let k = 0; k < count; k++) insertBlankPage(doc, index + k, size);
}

/** Whether copies of these pages show their fields as fixed text: see `duplicatePages`. */
export const copiesLoseFields = (doc: PdfDocument, indices: number[]): boolean =>
  hasForm(doc) &&
  (countSignatures(doc) > 0 || isEncrypted(doc)) &&
  indices.some((index) => readFields(doc, index).length > 0);

/**
 * Copy pages right after the last of them, keeping their order. Each copied field becomes
 * a field of its own, `name_2` (pdf-page-tools.md, Form fields on duplicated pages).
 * A signed file grows by a revision, which cannot take fields in, and the strings of an encrypted one
 * are encrypted for their own object: the answers of the copies stay as text there.
 */
export async function duplicatePages(doc: PdfDocument, indices: number[]): Promise<number> {
  const sorted = [...indices].sort((a, b) => a - b);
  const at = sorted[sorted.length - 1]! + 1;
  if (!hasForm(doc)) return importPages(doc, doc, at, sorted);
  if (countSignatures(doc) || isEncrypted(doc)) {
    const filled = copiesLoseFields(doc, sorted);
    const count = importPages(doc, doc, at, sorted);
    const copies = sorted.map((_, k) => at + k);
    if (filled) await flattenForms(doc, copies);
    return count;
  }
  const taken = new Set(allFields(doc).map(({ field }) => field.name));
  const names = new Map([...taken].map((name) => [name, name]));
  const count = importPages(doc, doc, at, sorted);
  const originals = new Map(
    copiedObjects(doc, doc, sorted, at).annots.map(([from, to]) => [to, from]),
  );
  const renamed = new Map<string, string>();
  const widgets = new Map<number, { name: string; from: number }>();
  sorted.forEach((index, k) => {
    const page = doc.page(at + k);
    for (const field of readFields(doc, index)) {
      if (!field.name) continue;
      let name = renamed.get(field.name);
      if (name === undefined) {
        let n = 2;
        while (taken.has(`${field.name}_${n}`)) n++;
        taken.add(`${field.name}_${n}`);
        name = `${field.name.slice(field.name.lastIndexOf('.') + 1)}_${n}`;
        renamed.set(field.name, name);
        names.set(field.name, `${field.name}_${n}`);
      }
      const annot = doc.m.FPDFPage_GetAnnot(page, field.index);
      try {
        const num = doc.m.EPDFAnnot_GetObjectNumber(annot);
        widgets.set(num, { name, from: originals.get(num) ?? 0 });
      } finally {
        doc.m.FPDFPage_CloseAnnot(annot);
      }
    }
  });
  doc.separateCopiedFields({ widgets, names });
  return count;
}

/**
 * Replace `indices` (in the current document) with pages from `source`. Bookmarks and links to a
 * replaced page open the page that takes its place, the last one where there are fewer.
 */
export async function replacePages(
  doc: PdfDocument,
  indices: number[],
  source: Uint8Array,
  sourceIndices?: number[],
  password?: string,
): Promise<void> {
  const targets = [...new Set(indices)].sort((a, b) => a - b);
  for (const i of targets) assertIndex(doc, i);
  if (targets.length === 0) return;
  const first = targets[0]!;
  const inserted = await importFilePages(doc, source, first, sourceIndices, password);
  // The originals moved down by `inserted`.
  const old = targets.map((i) => i + inserted);
  if (inserted) {
    const moved = new Map(old.map((i, k) => [i, first + Math.min(k, inserted - 1)]));
    moveBookmarks(doc, moved);
    moveLinks(doc, moved);
  }
  deletePages(doc, old);
}

/** A new document made of the given pages (in the given order). */
export async function extractPages(doc: PdfDocument, indices: number[]): Promise<Uint8Array> {
  return (await extractPageRanges(doc, [indices]))[0]!;
}

/** One new document per list of pages, with their form fields and bookmarks (pdf-page-tools.md). */
export async function extractPageRanges(
  doc: PdfDocument,
  ranges: number[][],
): Promise<Uint8Array[]> {
  let parsed: CanonicalPdf | undefined;
  const source = () => (parsed ??= doc.readForCopy());
  const bookmarks = readBookmarks(doc);
  const out: Uint8Array[] = [];
  for (const indices of ranges) {
    const { bytes, annots } = copyPages(doc, indices, bookmarks);
    const form = hasForm(doc) && indices.some((i) => readFields(doc, i).length);
    const made = form ? withCopiedFields(bytes, [{ source, annots }]) : bytes;
    out.push(
      leavesOut(doc, indices)
        ? withoutDeleted(made, { pages: new Set(), info: new Set(), deleted: true }, () =>
            readCanonicalPdf(made),
          )
        : made,
    );
  }
  return out;
}

const hasForm = (doc: PdfDocument) => doc.m.FPDF_GetFormType(doc.handle) !== 0;

function copyPages(doc: PdfDocument, indices: number[], bookmarks: Bookmark[]) {
  for (const i of indices) assertIndex(doc, i);
  if (indices.length === 0) throw new PdfError('INVALID_ARGUMENT', 'No pages selected');
  const m = doc.m;
  const out = PdfDocument.empty(m);
  try {
    importPages(out, doc, 0, indices);
    m.FPDF_CopyViewerPreferences(out.handle, doc.handle);
    const { annots } = copiedObjects(out, doc, indices, 0);
    const kept = bookmarksOfPages(bookmarks, indices);
    if (kept.length) writeBookmarks(out, kept);
    let bytes = saveHandle(doc, out.handle);
    if (kept.length) bytes = finishOutline(bytes, []);
    if (out.pageLabels?.used) bytes = withLabels(bytes, labelNames(out), []);
    return { bytes, annots };
  } finally {
    out.dispose();
  }
}

/** Serialise a bare document handle (full rewrite). */
export function saveHandle(doc: PdfDocument, handle: number): Uint8Array {
  return closeXrefGaps(writeDocument(doc.m, handle, FULL).slice());
}

function readBox(doc: PdfDocument, read: (ptr: number) => boolean): Box | null {
  const m = doc.m;
  return withAlloc(m, 16, (ptr) => {
    if (!read(ptr)) return null;
    const [left, top, right, bottom] = [0, 4, 8, 12].map((at) => readF32(m, ptr + at));
    return { left: left!, bottom: bottom!, right: right!, top: top! };
  });
}

/** Media and visible boxes in PDF user space, inherited from the page tree and unrotated. */
export function getPageBoxes(doc: PdfDocument, index: number): { media: Box; crop: Box } {
  const crop = visibleBox(doc, index);
  const media = readBox(doc, (ptr) => doc.m.EPDF_GetPageBoxByIndex(doc.handle, index, 0, ptr));
  return { media: media ?? crop, crop };
}

/**
 * What the page shows, in user space: its crop box, inherited from the page tree when the
 * page has none, clipped to the media box (FPDFPage_GetCropBox reads only the page's own).
 */
export function visibleBox(doc: PdfDocument, index: number): Box {
  assertIndex(doc, index);
  const page = doc.page(index);
  const box = readBox(doc, (ptr) => doc.m.FPDF_GetPageBoundingBox(page, ptr));
  if (!box) throw new PdfError('PAGE_LOAD', `Cannot read the size of page ${index + 1}`);
  return box;
}

/** Set the crop box of pages (user-space coordinates, y up). */
export function setCropBox(doc: PdfDocument, indices: number[], box: Box): void {
  if (box.right <= box.left || box.top <= box.bottom) {
    throw new PdfError('INVALID_ARGUMENT', 'Crop box must have a positive size');
  }
  for (const i of indices) {
    assertIndex(doc, i);
    const page = doc.page(i);
    doc.m.FPDFPage_SetCropBox(page, box.left, box.bottom, box.right, box.top);
    doc.releasePage(i);
    doc.invalidatePageInfo(i);
  }
}

/** Crop pages by margins in points, measured on each page as displayed. */
export function cropPages(
  doc: PdfDocument,
  indices: number[],
  margins: { top: number; right: number; bottom: number; left: number },
): void {
  for (const i of indices) {
    const { crop } = getPageBoxes(doc, i);
    // Margins are relative to the page as displayed; PDFium rotates for us.
    const rot = doc.pageInfo(i).rotation;
    const ins = [margins.top, margins.right, margins.bottom, margins.left];
    // Rotate the (top,right,bottom,left) tuple back into user space.
    const [top, right, bottom, left] = [
      ins[(0 + rot) % 4]!,
      ins[(1 + rot) % 4]!,
      ins[(2 + rot) % 4]!,
      ins[(3 + rot) % 4]!,
    ];
    setCropBox(doc, [i], {
      left: crop.left + left,
      bottom: crop.bottom + bottom,
      right: crop.right - right,
      top: crop.top - top,
    });
  }
}

/** Reset the crop box to the media box. */
export function clearCropBox(doc: PdfDocument, indices: number[]): void {
  for (const i of indices) {
    const { media } = getPageBoxes(doc, i);
    setCropBox(doc, [i], media);
  }
}

/**
 * Parse "1-3, 5, 8-" (1-based, inclusive, open-ended allowed) into 0-based
 * indices. Returns null when the text is not a valid range list.
 */
export function parsePageRanges(text: string, pageCount: number): number[] | null {
  const out: number[] = [];
  const parts = text
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  for (const part of parts) {
    const m = /^(\d+)?\s*(-\s*(\d+)?)?$/.exec(part);
    if (!m) return null;
    const hasDash = m[2] !== undefined;
    const a = m[1] !== undefined ? parseInt(m[1], 10) : 1;
    const b = hasDash ? (m[3] !== undefined ? parseInt(m[3], 10) : pageCount) : a;
    if (!m[1] && !hasDash) return null;
    if (a < 1 || b < a || b > pageCount) return null;
    for (let i = a; i <= b; i++) if (!out.includes(i - 1)) out.push(i - 1);
  }
  return out;
}

/** Split into several documents, one per range (0-based index arrays). */
export async function splitByRanges(
  bytes: Uint8Array,
  ranges: number[][],
  password?: string,
): Promise<Uint8Array[]> {
  const doc = await PdfDocument.open(bytes, password);
  try {
    return await extractPageRanges(doc, ranges);
  } finally {
    doc.dispose();
  }
}

/** Ranges for "every N pages". */
export function chunkRanges(pageCount: number, every: number): number[][] {
  const n = Math.max(1, Math.floor(every));
  const out: number[][] = [];
  for (let start = 0; start < pageCount; start += n) {
    out.push(Array.from({ length: Math.min(n, pageCount - start) }, (_, k) => start + k));
  }
  return out;
}
