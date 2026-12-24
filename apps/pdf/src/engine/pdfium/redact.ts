// SPDX-License-Identifier: Apache-2.0
/** Redaction: mark text/areas with /Redact annotations and apply (true content removal). */
import type { OcrWord } from '@gladoffice/ocr';
import { PdfError } from '../errors';
import type { PdfDocument } from './document';
import {
  free,
  readF32,
  readI32,
  readUtf16,
  readUtf8,
  withAlloc,
  withUtf16,
  writeBytes,
  writeF32,
} from './memory';
import { readAnnotRect, writeAnnotRect, type Rect } from './links';
import {
  ANNOT,
  boundsOf,
  newAnnotName,
  readAnnotations,
  unionRect,
  type AnnotationInfo,
} from './annots';
import { deviceToPage, rectToDevice } from './coords';
import { renderPage, type RenderedBitmap } from './render';
import { ocrScale } from '../ocr/raster';
import { createImageObject, createRectObject, generateContent, insertObject } from './objects';
import { visibleBox } from './pages';
import type { JpegEncoder } from './compress';
import { readPageImages } from './page-images';
import { readLetters } from './text';
import { intersects, leftUnder, removablePages, switchObjects, underMark } from './removable';

export const FPDF_ANNOT_REDACT = 28;

interface RedactionMark extends AnnotationInfo {
  overlayText: string;
}

const COLOR_INTERIOR = 1;
const COLOR_OVERLAY = 2;

function applyMarkProps(doc: PdfDocument, annot: number, overlayText?: string): void {
  const m = doc.m;
  withUtf16(m, newAnnotName(), (p) => m.FPDFAnnot_SetStringValue(annot, 'NM', p));
  m.FPDFAnnot_SetFlags(annot, 4);
  m.EPDFAnnot_SetColor(annot, COLOR_INTERIOR, 0, 0, 0);
  m.EPDFAnnot_SetColor(annot, 0, 255, 0, 0);
  if (overlayText) {
    withUtf16(m, overlayText, (p) => m.EPDFAnnot_SetOverlayText(annot, p));
    m.EPDFAnnot_SetColor(annot, COLOR_OVERLAY, 255, 255, 255);
    m.EPDFAnnot_SetDefaultAppearance(annot, 4, 10, 255, 255, 255);
  }
}

/** Mark text by quads (page space) for redaction. Returns the annotation index. */
export function markTextRedaction(
  doc: PdfDocument,
  pageIndex: number,
  quads: Rect[],
  overlayText?: string,
): number {
  if (!quads.length) throw new PdfError('INVALID_ARGUMENT', 'Nothing to redact');
  const m = doc.m;
  const page = doc.page(pageIndex);
  const annot = m.EPDFPage_CreateAnnot(page, FPDF_ANNOT_REDACT);
  if (!annot) throw new PdfError('INTERNAL', 'Cannot create redaction');
  try {
    writeAnnotRect(doc, annot, unionRect(quads));
    withAlloc(m, 32, (q) => {
      for (const r of quads) {
        [r.left, r.top, r.right, r.top, r.left, r.bottom, r.right, r.bottom].forEach((v, k) =>
          writeF32(m, q + k * 4, v),
        );
        m.FPDFAnnot_AppendAttachmentPoints(annot, q);
      }
    });
    applyMarkProps(doc, annot, overlayText);
    return m.FPDFPage_GetAnnotIndex(page, annot);
  } finally {
    m.FPDFPage_CloseAnnot(annot);
  }
}

/** Mark a rectangular area (page space) for redaction. */
export const markAreaRedaction = (
  doc: PdfDocument,
  pageIndex: number,
  rect: Rect,
  overlayText?: string,
): number => markTextRedaction(doc, pageIndex, [rect], overlayText);

/** Pending redaction marks across the document. */
export function listRedactions(doc: PdfDocument): { pageIndex: number; mark: RedactionMark }[] {
  const out: { pageIndex: number; mark: RedactionMark }[] = [];
  for (let p = 0; p < doc.pageCount; p++) {
    for (const a of readAnnotations(doc, p, true)) {
      if (a.subtype !== (FPDF_ANNOT_REDACT as number)) continue;
      out.push({ pageIndex: p, mark: { ...a, overlayText: '' } });
    }
  }
  return out;
}

interface ApplyOptions {
  /** Replace each affected page's content with a flattened image (safest). */
  rasterizePages?: boolean;
  /** The very words that were chosen; without them, the text under the marks. */
  phrase?: string;
  /** Stores the pages that JPEGs filled, a scan or a photo; without it, or for null, a PNG. */
  encodeJpeg?: JpegEncoder;
}

/**
 * The black boxes for one mark's regions: a text redaction's character boxes run together
 * into one bar per line (glyph boxes leave gaps and differ in height). Only one mark's boxes
 * merge, so two nearby marks never black out the unselected space between them.
 */
function lineBoxes(regions: Rect[]): Rect[] {
  const boxes: Rect[] = [];
  for (const r of [...regions].sort((a, b) => a.left - b.left)) {
    const line = boxes.find(
      (b) =>
        Math.min(b.top, r.top) > Math.max(b.bottom, r.bottom) &&
        r.left - b.right < Math.max(b.top - b.bottom, r.top - r.bottom),
    );
    if (line) Object.assign(line, unionRect([line, r]));
    else boxes.push({ ...r });
  }
  return boxes;
}

/** Whether `rect` (native points) overlaps what the page shows, its crop box. */
export function onVisiblePage(doc: PdfDocument, pageIndex: number, rect: Rect): boolean {
  return intersects(rect, visibleBox(doc, pageIndex));
}

export const OFF_PAGE_AREA =
  "The area lies outside the visible page: give it in native PDF points inside the page's box (pdf_pages_list).";

function redactionRegions(doc: PdfDocument, pageIndex: number): Rect[][] {
  const m = doc.m;
  const page = doc.page(pageIndex);
  const marks: Rect[][] = [];
  for (let i = 0; i < m.FPDFPage_GetAnnotCount(page); i++) {
    const a = m.FPDFPage_GetAnnot(page, i);
    if (!a) continue;
    try {
      if (m.FPDFAnnot_GetSubtype(a) !== FPDF_ANNOT_REDACT) continue;
      const regions: Rect[] = [];
      marks.push(regions);
      const count = m.FPDFAnnot_CountAttachmentPoints(a);
      if (!count) {
        const r = readAnnotRect(doc, a);
        const corners = [
          { x: r.left, y: r.bottom },
          { x: r.right, y: r.top },
        ];
        regions.push(boundsOf(corners));
      }
      withAlloc(m, 32, (q) => {
        for (let k = 0; k < count; k++) {
          if (!m.FPDFAnnot_GetAttachmentPoints(a, k, q))
            throw new PdfError('INTERNAL', 'Cannot read redaction area');
          const corners = [0, 8, 16, 24].map((at) => ({
            x: readF32(m, q + at),
            y: readF32(m, q + at + 4),
          }));
          regions.push(boundsOf(corners));
        }
      });
    } finally {
      m.FPDFPage_CloseAnnot(a);
    }
  }
  return marks;
}

/** Derive terms from source character order, never one term per tiny quad. */
function selectedSensitiveTerms(doc: PdfDocument, regions: Map<number, Rect[]>): Set<string> {
  const terms = new Set<string>();
  let checks = 0,
    totalLength = 0;
  for (const [pageIndex, rects] of regions) {
    if (rects.length > 10_000)
      throw new PdfError('UNSUPPORTED', 'Redaction text scope exceeds its bounded work');
    let span = '';
    const flush = () => {
      const term = span.trim();
      if (term) {
        totalLength += term.length;
        if (term.length > 65_536 || totalLength > 4 * 1024 * 1024 || terms.size >= 10_000)
          throw new PdfError('UNSUPPORTED', 'Redaction text terms exceed their budget');
        terms.add(term);
      }
      span = '';
    };
    for (const { text, box } of readLetters(doc, pageIndex)) {
      const selected =
        !!text &&
        !!box &&
        rects.some((rect) => {
          if (++checks > 8_000_000)
            throw new PdfError('UNSUPPORTED', 'Redaction geometry exceeds its bounded work');
          if (text.trim()) return intersects(rect, box);
          // Whitespace has no ink. Its advance box must itself be covered;
          // nearby selected glyphs alone do not authorize bridging the gap.
          const x = (box.left + box.right) / 2,
            y = (box.bottom + box.top) / 2;
          return x > rect.left && x < rect.right && y > rect.bottom && y < rect.top;
        });
      if (selected) span += text;
      else flush();
    }
    flush();
  }
  return terms;
}

/** The text under the pending marks, to look for it elsewhere once they are applied. */
export function redactedText(doc: PdfDocument): Set<string> {
  const marks = listRedactions(doc).map(({ pageIndex }) => pageIndex);
  return selectedSensitiveTerms(
    doc,
    new Map(marks.map((page) => [page, redactionRegions(doc, page).flat()])),
  );
}

/** Remove the entire affected annotation/field, including linked popups and replies. */
function removeSensitiveAnnotations(
  doc: PdfDocument,
  regions: Map<number, Rect[]>,
  terms: ReadonlySet<string>,
): void {
  const m = doc.m;
  const strings = (a: number, keys: string[]) =>
    keys.map((key) => readUtf16(m, (b, l) => m.FPDFAnnot_GetStringValue(a, key, b, l))).join('\n');
  const records: {
    page: number;
    index: number;
    object: number;
    field: number;
    links: number[];
    remove: boolean;
  }[] = [];
  const removedObjects = new Set<number>();
  const removedFields = new Set<number>();
  for (let p = 0; p < doc.pageCount; p++) {
    const page = doc.page(p);
    for (let i = 0; i < m.FPDFPage_GetAnnotCount(page); i++) {
      const a = m.FPDFPage_GetAnnot(page, i);
      if (!a) continue;
      try {
        const subtype = m.FPDFAnnot_GetSubtype(a);
        if (subtype === FPDF_ANNOT_REDACT) continue;
        const object = m.EPDFAnnot_GetObjectNumber(a);
        const field =
          subtype === ANNOT.WIDGET ? m.EPDFAnnot_GetFormFieldObjectNumber(doc.form, a) : 0;
        const links: number[] = [];
        for (const key of ['IRT', 'Popup', ...(subtype === ANNOT.POPUP ? ['Parent'] : [])]) {
          const linked = m.FPDFAnnot_GetLinkedAnnot(a, key);
          if (linked) {
            links.push(m.EPDFAnnot_GetObjectNumber(linked));
            m.FPDFPage_CloseAnnot(linked);
          }
        }
        let text = strings(a, ['Contents', 'RC', 'T', 'Subj', 'TU', 'V', 'DV', 'RV']);
        if (field) {
          text +=
            '\n' + readUtf16(m, (b, l) => m.EPDFAnnot_GetFormFieldRawValue(doc.form, a, b, l));
          text +=
            '\n' + readUtf16(m, (b, l) => m.FPDFAnnot_GetFormFieldAlternateName(doc.form, a, b, l));
          for (let k = 0; k < m.FPDFAnnot_GetOptionCount(doc.form, a); k++) {
            text += '\n' + readUtf16(m, (b, l) => m.FPDFAnnot_GetOptionLabel(doc.form, a, k, b, l));
          }
        }
        const remove =
          (regions.get(p) ?? []).some((r) => intersects(r, readAnnotRect(doc, a))) ||
          [...terms].some((term) => text.includes(term));
        records.push({ page: p, index: i, object, field, links, remove });
        if (remove && object) removedObjects.add(object);
        if (remove && field) removedFields.add(field);
      } finally {
        m.FPDFPage_CloseAnnot(a);
      }
    }
  }
  // A field can have widgets on several pages, and replies can themselves have replies.
  let changed = true;
  while (changed) {
    changed = false;
    for (const record of records) {
      if (
        !record.remove &&
        ((record.field && removedFields.has(record.field)) ||
          record.links.some((n) => n && removedObjects.has(n)))
      ) {
        record.remove = true;
        if (record.object) removedObjects.add(record.object);
        if (record.field) removedFields.add(record.field);
        changed = true;
      }
      if (record.remove)
        for (const linked of record.links) {
          // Popups must also disappear when only their owning annotation intersects.
          const popup = records.find((r) => r.object === linked && r.links.includes(record.object));
          if (popup && !popup.remove) {
            popup.remove = true;
            removedObjects.add(popup.object);
            changed = true;
          }
        }
    }
  }
  doc.excludeRedactedObjects([...removedObjects, ...removedFields]);
  // a field's widget on another page shows its value in that page's thumbnail too
  doc.scrubOnSave({ pageIndices: records.filter((r) => r.remove).map((r) => r.page) });
  // Indices are stable until this point; delete backwards on each page.
  for (const record of records.reverse()) {
    if (!record.remove) continue;
    const page = doc.page(record.page);
    if (!m.EPDFPage_RemoveAnnot(page, record.index))
      throw new PdfError('INTERNAL', 'Cannot remove redacted annotation');
  }
}

/** What a save can hold: it is read as one string, which has at most 512 MB in Chrome. */
const MAX_SAVED = 500e6;

/** What applying the marks did, both by page index. */
interface Applied {
  pages: number[];
  /** those that became pictures, as a mark touches what cannot surely be removed (removable.ts) */
  pictures: number[];
}

/** Apply every pending redaction. */
export async function applyRedactions(doc: PdfDocument, opts: ApplyOptions = {}): Promise<Applied> {
  const m = doc.m;
  const regions = new Map<number, Rect[]>();
  const boxes = new Map<number, Rect[]>();
  for (let p = 0; p < doc.pageCount; p++) {
    const marks = redactionRegions(doc, p);
    const rects = marks.flat();
    if (!rects.length) continue;
    regions.set(p, rects);
    boxes.set(p, marks.flatMap(lineBoxes));
  }
  const applied: Applied = { pages: [...regions.keys()], pictures: [] };
  if (!regions.size) return applied;
  const terms = opts.phrase ? new Set([opts.phrase]) : selectedSensitiveTerms(doc, regions);
  const letters = new Map([...regions.keys()].map((page) => [page, readLetters(doc, page)]));
  const removable = opts.rasterizePages
    ? new Map<number, number[]>()
    : removablePages(doc, regions);
  removeSensitiveAnnotations(doc, regions, terms);
  let stored = 0;
  for (const [p, rects] of regions) {
    const others = removable.get(p);
    if (others) {
      if (!m.EPDFPage_ApplyRedactions(doc.page(p)))
        throw new PdfError('INTERNAL', `Redaction failed on page ${p + 1}`);
      switchObjects(doc, others, true);
      generateContent(doc, p);
    }
    const picture = !others || leftUnder(doc, p, rects);
    // PDFium leaves the space blank; the usual black box shows that something was removed. In a
    // picture it is all that covers the content, also in the pixels that its edges run through.
    const by = picture ? 0.5 : 0;
    for (const r of boxes.get(p)!) {
      const [width, height] = [r.right - r.left + 2 * by, r.top - r.bottom + 2 * by];
      const fill = { r: 0, g: 0, b: 0, a: 255 };
      const box = createRectObject(doc, r.left - by, r.bottom - by, width, height, { fill });
      insertObject(doc, p, box);
    }
    if (!picture) {
      generateContent(doc, p);
      continue;
    }
    const { dpi, photo } = pictureOf(doc, p);
    const size = await rasterizePage(doc, p, dpi, photo ? opts.encodeJpeg : undefined);
    stored += size.bytes;
    // many pages alike are not made for minutes before they turn out not to fit
    const alike = applied.pages[9] === p ? (stored / 10) * regions.size : 0;
    if (Math.max(stored, alike / 2) > MAX_SAVED)
      throw new PdfError('OUT_OF_MEMORY', 'The redacted PDF would be too large: split it first');
    if (opts.rasterizePages) continue;
    applied.pictures.push(p);
    const { addInvisibleText } = await import('../ocr/textLayer');
    addInvisibleText(doc, p, wordsOutside(doc, p, letters.get(p)!, boxes.get(p)!, size), size);
  }
  doc.scrubOnSave({ pageIndices: applied.pages, xfa: true });
  return applied;
}

/** The words of `letters` that no mark touches, placed on a picture of the page. */
function wordsOutside(
  doc: PdfDocument,
  page: number,
  letters: ReturnType<typeof readLetters>,
  marks: Rect[],
  { scale }: { scale: number },
): Omit<OcrWord, 'block' | 'line'>[] {
  const words: Omit<OcrWord, 'block' | 'line'>[] = [];
  let word: (typeof words)[number] | null = null;
  for (const { text, box } of letters) {
    // PDFium gives a line break or a control character where a word ends
    if (text.trim() <= ' ' || !box || underMark(box, marks)) {
      word = null;
      continue;
    }
    const { left, top, width, height } = rectToDevice(doc, page, box, scale);
    if (!word) words.push((word = { text: '', x0: left, y0: top, x1: 0, y1: 0, confidence: 100 }));
    word.text += text;
    word.x0 = Math.min(word.x0, left);
    word.y0 = Math.min(word.y0, top);
    word.x1 = Math.max(word.x1, left + width);
    word.y1 = Math.max(word.y1, top + height);
  }
  return words;
}

/** Dots per inch of a page as a picture, more where one on it is sharper, and if JPEGs fill it. */
function pictureOf(doc: PdfDocument, page: number): { dpi: number; photo: boolean } {
  const m = doc.m;
  const { width, height } = doc.pageInfo(page);
  let dpi = 200;
  let filled = 0;
  for (const { object, rect, pixels } of readPageImages(doc, page)) {
    const area = (rect.right - rect.left) * (rect.top - rect.bottom);
    if (pixels && pixels.width * pixels.height > (200 / 72) ** 2 * area) dpi = 300;
    const last = m.FPDFImageObj_GetImageFilterCount(object) - 1;
    const filter = readUtf8(m, (b, l) => m.FPDFImageObj_GetImageFilter(object, last, b, l));
    if (/^(DCT|JPX)Decode$/.test(filter)) filled += area;
  }
  return { dpi, photo: filled > (width * height) / 2 };
}

/**
 * An image object from a drawn page, copied from a document of its own: where PDFium compresses
 * a picture it keeps a buffer of the raw size, 35 MB for a scanned page, and a copy does not.
 */
function compressedImage(doc: PdfDocument, { data, width, height }: RenderedBitmap): number {
  const m = doc.m;
  const own = m.FPDF_CreateNewDocument();
  const sheet = m.FPDFPage_New(own, 0, 1, 1);
  const image = m.FPDFPageObj_NewImageObj(own);
  const source = writeBytes(m, new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  const stored = withAlloc(m, 4, (out) => {
    const size = m.EPDF_PNG_EncodeRGBA(source, width, height, width * 4, 1, out);
    free(m, source);
    const png = size && readI32(m, out);
    const done = png && m.EPDFImageObj_SetPng(0, 0, image, png, size);
    free(m, png);
    return done;
  });
  m.FPDFPage_InsertObject(sheet, image);
  m.FPDFPage_GenerateContent(sheet);
  m.FPDF_ClosePage(sheet);
  const drawing = stored && m.FPDF_NewXObjectFromPage(doc.handle, own, 0);
  m.FPDF_CloseDocument(own);
  if (!drawing) throw new PdfError('OUT_OF_MEMORY', 'Cannot store the picture of the page');
  const form = m.FPDF_NewFormObjectFromXObject(drawing);
  const copy = m.FPDFFormObj_GetObject(form, 0);
  m.FPDFFormObj_RemoveObject(form, copy);
  m.FPDFPageObj_Destroy(form);
  m.FPDF_CloseXObject(drawing);
  return copy;
}

/**
 * Replace a page's content with a single image of itself (drops all text/vectors) and take off
 * its redaction marks. Its other annotations stay as they are: the redaction already removed the
 * ones it touched. Returns the size of the image, and of what it is stored in.
 */
export async function rasterizePage(
  doc: PdfDocument,
  pageIndex: number,
  dpi = 200,
  encodeJpeg?: JpegEncoder,
): Promise<{ width: number; height: number; scale: number; bytes: number }> {
  const m = doc.m;
  const info = doc.pageInfo(pageIndex);
  const scale = ocrScale(info.width, info.height, dpi);
  const drawn = renderPage(doc, pageIndex, { scale, annotations: false, forms: false });
  const { width, height } = drawn;
  // without a browser the command line's encoder fails
  const jpeg = await encodeJpeg?.(new Uint8Array(drawn.data.buffer), width, height, 85).catch(
    () => null,
  );
  const page = doc.page(pageIndex);
  for (let i = m.FPDFPage_CountObjects(page) - 1; i >= 0; i--) {
    const obj = m.FPDFPage_GetObject(page, i);
    if (obj && m.FPDFPage_RemoveObject(page, obj)) m.FPDFPageObj_Destroy(obj);
  }
  m.EPDFPage_ApplyRedactions(page);
  const img = jpeg
    ? createImageObject(doc, pageIndex, { jpeg, width, height }, 0, 0, 1, 1)
    : compressedImage(doc, drawn);
  const bytes = m.FPDFImageObj_GetImageDataRaw(img, 0, 0);
  // The picture shows the page as displayed, after /Rotate and the crop box; its unit square
  // goes between the corners that this has in the page's own space. It is a hair smaller, as a
  // corner that is rounded up would stretch the picture to the next row of pixels.
  const corner = (x: number, y: number) => deviceToPage(doc, pageIndex, x, y, scale);
  const [origin, right, up] = [corner(0, height), corner(width, height), corner(0, 0)];
  const across = [right.x - origin.x, right.y - origin.y] as const;
  const along = [up.x - origin.x, up.y - origin.y] as const;
  m.FPDFPageObj_Transform(img, 0.99998, 0, 0, 0.99998, 0.00001, 0.00001);
  m.FPDFPageObj_Transform(img, ...across, ...along, origin.x, origin.y);
  m.FPDFPageObj_TransformClipPath(img, ...across, ...along, origin.x, origin.y);
  insertObject(doc, pageIndex, img);
  generateContent(doc, pageIndex);
  doc.releasePage(pageIndex);
  return { width, height, scale, bytes };
}
