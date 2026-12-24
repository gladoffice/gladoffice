// SPDX-License-Identifier: Apache-2.0
/** Redaction: mark text/areas with /Redact annotations and apply (true content removal). */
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
import { deviceToPage } from './coords';
import { renderPage, type RenderedBitmap } from './render';
import { ocrScale } from '../ocr/raster';
import { createImageObject, createRectObject, generateContent, insertObject } from './objects';
import { visibleBox } from './pages';
import type { JpegEncoder } from './compress';
import { placed, readPageImages } from './page-images';
import { letterAt, lineBoxes, readLetters, withTextPage, type Letter } from './text';
import { selectionRects } from './textsel';
import { wholeWords } from './text-places';
import { intersects, leftUnder, letterUnder, removablePages, switchObjects } from './removable';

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
  /** Stores the pages that JPEGs filled, a scan or a photo; where it cannot, they are PNG. */
  encodeJpeg?: JpegEncoder;
}

/**
 * Where the print of a letter may be, as parts of the place of its invisible text: Tesseract's has
 * no room for what hangs below the line, and in ours a word without tall letters stands lower.
 */
const PRINT = { left: -0.25, bottom: -0.25, right: 1.25, top: 1.1 };

/**
 * What a text mark on `letters` from `from` to before `to` covers. Invisible text has no ink: its
 * place, a little widened, stands for the print under it, and a word is covered whole, as where
 * its letters are within it is a guess (not in scripts of even width). Null where a letter's
 * place on the print cannot be told.
 */
export function markedRects(
  doc: PdfDocument,
  pageIndex: number,
  letters: Letter[],
  from: number,
  to: number,
): Rect[] | null {
  const joined = (i: number) =>
    !!letters[i]?.hidden &&
    letters[i].text.trim() > ' ' &&
    !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(letters[i].text);
  while (joined(from) && joined(from - 1)) from--;
  while (joined(to - 1) && joined(to)) to++;
  const scans = readPageImages(doc, pageIndex).map(({ rect }) => rect);
  const rects: Rect[] = [];
  for (const letter of letters.slice(from, to)) {
    const { text, box, hidden, place } = letter;
    if (!text.trim()) continue;
    const size = Math.hypot(place[2], place[3]);
    const told = size >= 1 && size < doc.pageInfo(pageIndex).height;
    if (!box || (hidden && !(told && (!scans.length || letterUnder(letter, scans))))) return null;
    rects.push(hidden ? placed(place, PRINT) : box);
  }
  return rects;
}

/** What Mark text covers for characters [start, start + count) of a page; null as `markedRects`. */
export function redactionRects(
  doc: PdfDocument,
  pageIndex: number,
  start: number,
  count: number,
): Rect[] | null {
  const letters = withTextPage(doc, pageIndex, (tp) =>
    Array.from({ length: doc.m.FPDFText_CountChars(tp) }, (_, i) => letterAt(doc, tp, i)),
  );
  if (!letters.slice(start, start + count).some(({ hidden }) => hidden))
    return selectionRects(doc, pageIndex, start, count);
  const rects = markedRects(doc, pageIndex, letters, start, start + count);
  return rects && lineBoxes(rects);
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
    for (const letter of readLetters(doc, pageIndex)) {
      const { text, box } = letter;
      const selected =
        !!text &&
        !!box &&
        rects.some((rect) => {
          if (++checks > 8_000_000)
            throw new PdfError('UNSUPPORTED', 'Redaction geometry exceeds its bounded work');
          if (text.trim()) return letterUnder(letter, [rect]);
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

/**
 * Remove the entire affected annotation/field, including linked popups and replies: those under
 * a mark, and those that hold one of the terms as whole words. Returns what to tell of them.
 */
function removeSensitiveAnnotations(
  doc: PdfDocument,
  regions: Map<number, Rect[]>,
  terms: ReadonlySet<string>,
): Applied['removed'] {
  const m = doc.m;
  const held = wholeWords(terms);
  const read = (get: Parameters<typeof readUtf16>[1]) => readUtf16(m, get);
  const records = [];
  for (let p = 0; p < doc.pageCount; p++) {
    const page = doc.page(p);
    for (let i = 0; i < m.FPDFPage_GetAnnotCount(page); i++) {
      const a = m.FPDFPage_GetAnnot(page, i);
      if (!a) continue;
      try {
        const subtype = m.FPDFAnnot_GetSubtype(a);
        if (subtype === FPDF_ANNOT_REDACT) continue;
        const field =
          subtype === ANNOT.WIDGET ? m.EPDFAnnot_GetFormFieldObjectNumber(doc.form, a) : 0;
        const linked = (key: string) => {
          const other = m.FPDFAnnot_GetLinkedAnnot(a, key);
          const object = other && m.EPDFAnnot_GetObjectNumber(other);
          if (other) m.FPDFPage_CloseAnnot(other);
          return object;
        };
        // `own` goes with the annotation, and it goes with any of `ties`
        const own = [m.EPDFAnnot_GetObjectNumber(a), field, linked('Popup')];
        const ties = [...own, linked('IRT'), subtype === ANNOT.POPUP ? linked('Parent') : 0];
        const texts = ['Contents', 'RC', 'T', 'Subj', 'TU', 'V', 'DV', 'RV'].map((key) =>
          read((b, l) => m.FPDFAnnot_GetStringValue(a, key, b, l)),
        );
        const name = field && read((b, l) => m.FPDFAnnot_GetFormFieldName(doc.form, a, b, l));
        if (field) {
          texts.push(read((b, l) => m.EPDFAnnot_GetFormFieldRawValue(doc.form, a, b, l)));
          texts.push(read((b, l) => m.FPDFAnnot_GetFormFieldAlternateName(doc.form, a, b, l)));
          for (let k = 0; k < m.FPDFAnnot_GetOptionCount(doc.form, a); k++)
            texts.push(read((b, l) => m.FPDFAnnot_GetOptionLabel(doc.form, a, k, b, l)));
        }
        const remove =
          (regions.get(p) ?? []).some((r) => intersects(r, readAnnotRect(doc, a))) ||
          held.test(texts.join('\n'));
        // never the redacted words themselves
        const named = name && !held.test(name) ? name : p + 1;
        const told = subtype === ANNOT.POPUP || subtype === ANNOT.LINK ? '' : named;
        records.push({ page: p, index: i, told, own, ties, remove });
      } finally {
        m.FPDFPage_CloseAnnot(a);
      }
    }
  }
  // A field can have widgets on several pages, and replies can themselves have replies.
  const gone = new Set<number>();
  for (let before = -1; before < gone.size;) {
    before = gone.size;
    for (const record of records) {
      record.remove ||= record.ties.some((object) => gone.has(object));
      if (record.remove) for (const object of record.own) if (object) gone.add(object);
    }
  }
  const removed = records.filter((record) => record.remove);
  doc.excludeRedactedObjects(gone);
  // a field's widget on another page shows its value in that page's thumbnail too
  doc.scrubOnSave({ pageIndices: removed.map((record) => record.page) });
  // Indices are stable until this point; delete backwards on each page.
  for (const { page, index } of [...removed].reverse())
    if (!m.EPDFPage_RemoveAnnot(doc.page(page), index))
      throw new PdfError('INTERNAL', 'Cannot remove redacted annotation');
  return [...new Set(removed.flatMap(({ told }) => told || []))];
}

/** What applying the marks did, by page index. */
interface Applied {
  pages: number[];
  /** those that became pictures, as a mark touches what cannot surely be removed (removable.ts) */
  pictures: number[];
  /** the form fields that went, by name, and the pages of notes, by one-based number */
  removed: (string | number)[];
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
  const applied: Applied = { pages: [...regions.keys()], pictures: [], removed: [] };
  if (!regions.size) return applied;
  const terms = opts.phrase ? new Set([opts.phrase]) : selectedSensitiveTerms(doc, regions);
  const letters = new Map([...regions.keys()].map((page) => [page, readLetters(doc, page)]));
  const removable = opts.rasterizePages
    ? new Map<number, number[]>()
    : removablePages(doc, regions, letters);
  applied.removed = removeSensitiveAnnotations(doc, regions, terms);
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
    // a save reads the file as one string, at most 512 MB in Chrome; ten pages tell what many
    // alike come to
    const alike = applied.pages[9] === p ? (stored / 10) * regions.size : 0;
    if (Math.max(stored, alike / 2) > 500e6)
      throw new PdfError('OUT_OF_MEMORY', 'The redacted PDF would be too large: split it first');
    if (opts.rasterizePages) continue;
    applied.pictures.push(p);
    const { addHiddenWords } = await import('../ocr/glyphless');
    addHiddenWords(doc, p, wordsOutside(letters.get(p)!, boxes.get(p)!));
  }
  doc.scrubOnSave({ pageIndices: applied.pages, xfa: true });
  return applied;
}

/** The words of `letters` that no mark is on. */
function wordsOutside(letters: Letter[], marks: Rect[]): Letter[][] {
  const words: Letter[][] = [[]];
  for (const letter of letters)
    // PDFium gives a line break or a control character where a word ends
    if (letter.text.trim() <= ' ' || !letter.box || letterUnder(letter, marks)) words.push([]);
    else words.at(-1)!.push(letter);
  return words.filter((word) => word.length);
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
  const rgba = new Uint8Array(drawn.data.buffer);
  const jpeg = await encodeJpeg?.(rgba, width, height, 85).catch(() => null);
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
