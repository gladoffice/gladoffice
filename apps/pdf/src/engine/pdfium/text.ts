// SPDX-License-Identifier: Apache-2.0
/** Text extraction helpers built on FPDFText_*; also used by search (M4). */
import type { PdfDocument } from './document';
import type { Rect } from './links';
import { heapU8, readF32, readF64, readUtf8, withAlloc } from './memory';
import { objectBounds } from './objects';
import { compose, IDENTITY, matrix, placed, type Matrix } from './page-images';

/** FPDFPageObj_GetType values. */
export const FPDF_PAGEOBJ_TEXT = 1;
export const FPDF_PAGEOBJ_PATH = 2;
export const FPDF_PAGEOBJ_IMAGE = 3;
export const FPDF_PAGEOBJ_FORM = 5;

type Box = [number, number, number, number];
/** An OCR layer's letters have no ink, and PDFium gives them a height of 0.01 points. */
const NO_INK = 0.05;

/** Run `fn` with a loaded FPDF_TEXTPAGE, closing it afterwards. */
export function withTextPage<T>(doc: PdfDocument, index: number, fn: (textPage: number) => T): T {
  const textPage = doc.m.FPDFText_LoadPage(doc.page(index));
  if (!textPage) throw new Error(`FPDFText_LoadPage failed for page ${index + 1}`);
  try {
    return fn(textPage);
  } finally {
    doc.m.FPDFText_ClosePage(textPage);
  }
}

/** All text on a page in content order, as PDFium reports it. */
export function extractPageText(doc: PdfDocument, index: number): string {
  const m = doc.m;
  return withTextPage(doc, index, (tp) => {
    const count = m.FPDFText_CountChars(tp);
    if (count <= 0) return '';
    return withAlloc(m, (count + 1) * 2, (buf) => {
      const written = m.FPDFText_GetText(tp, 0, count, buf);
      const bytes = new Uint8Array(
        (m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory.buffer,
        buf,
        Math.max(0, written - 1) * 2,
      );
      return new TextDecoder('utf-16le').decode(bytes);
    });
  });
}

/** Whether a text object leaves any ink, drawn by itself at `scale`. */
function inked({ m, handle }: PdfDocument, page: number, object: number, scale: number): boolean {
  const bitmap = m.FPDFTextObj_GetRenderedBitmap(handle, page, object, scale);
  if (!bitmap) return false;
  const at = m.FPDFBitmap_GetBuffer(bitmap);
  const size = m.FPDFBitmap_GetStride(bitmap) * m.FPDFBitmap_GetHeight(bitmap);
  const ink = heapU8(m)
    .subarray(at, at + size)
    .some((value) => value > 0);
  m.FPDFBitmap_Destroy(bitmap);
  return ink;
}

/**
 * Which letters of a loaded page do not surely print themselves, as the recognized text of a scan:
 * what draws them leaves no ink, or a picture drawn later covers them
 * (docs/spec/editors/pdf.md, What redaction and Remove metadata take out).
 */
function hiddenLetters(doc: PdfDocument, page: number) {
  const m = doc.m;
  const pictures: Rect[] = [];
  const drawn = new Map<number, { over: number; scale: number; ink?: boolean }>();
  const walk = (count: number, at: (i: number) => number, outer: Matrix) => {
    for (let i = 0; i < count; i++) {
      const object = at(i);
      const type = m.FPDFPageObj_GetType(object);
      if (type === FPDF_PAGEOBJ_TEXT)
        drawn.set(object, { over: pictures.length, scale: Math.hypot(outer[0], outer[1]) });
      else if (type === FPDF_PAGEOBJ_IMAGE) pictures.push(placed(outer, objectBounds(doc, object)));
      else if (type === FPDF_PAGEOBJ_FORM)
        walk(
          m.FPDFFormObj_CountObjects(object),
          (j) => m.FPDFFormObj_GetObject(object, j),
          compose(outer, matrix(doc, object)),
        );
    }
  };
  walk(m.FPDFPage_CountObjects(page), (i) => m.FPDFPage_GetObject(page, i), IDENTITY);
  return (tp: number, i: number, { left, bottom, right, top }: Rect): boolean => {
    const object = m.FPDFText_GetTextObject(tp, i);
    const text = drawn.get(object);
    if (!text) return true;
    text.ink ??= inked(doc, page, object, text.scale);
    const [x, y] = [(left + right) / 2, (bottom + top) / 2];
    const covers = (p: Rect) => p.left < x && x < p.right && p.bottom < y && y < p.top;
    return !text.ink || pictures.slice(text.over).some(covers);
  };
}

/** A character, '' for one without a letter. */
interface Letter {
  text: string;
  /** of the ink, or of the place for a space or a letter without ink; null where PDFium knows none */
  box: Rect | null;
  /** a letter that does not surely print itself */
  hidden: boolean;
}

function lettersOf(doc: PdfDocument, page: number, tp: number, start: number, count: number) {
  const m = doc.m;
  const isHidden = hiddenLetters(doc, page);
  return withAlloc(m, 32, (p) =>
    Array.from({ length: Math.max(0, count) }, (_, k): Letter => {
      const i = start + k;
      const code = m.FPDFText_GetUnicode(tp, i);
      const text = code && code <= 0x10ffff ? String.fromCodePoint(code) : '';
      const letter = (box: Rect) => ({ text, box, hidden: !!text.trim() && isHidden(tp, i, box) });
      if (text.trim() && m.FPDFText_GetCharBox(tp, i, p, p + 8, p + 16, p + 24)) {
        const [left, right, bottom, top] = [0, 8, 16, 24].map((at) => readF64(m, p + at)) as Box;
        if (right > left && top - bottom > NO_INK) return letter({ left, right, bottom, top });
      }
      if (!m.FPDFText_GetLooseCharBox(tp, i, p)) return { text, box: null, hidden: !!text.trim() };
      const [left, top, right, bottom] = [0, 4, 8, 12].map((at) => readF32(m, p + at)) as Box;
      return letter({ left, right, bottom, top });
    }),
  );
}

/** Whether any of `count` characters of a page from `start` on is hidden. */
export const holdsHidden = (doc: PdfDocument, index: number, start: number, count: number) =>
  withTextPage(doc, index, (tp) =>
    lettersOf(doc, doc.page(index), tp, start, count).some(({ hidden }) => hidden),
  );

/**
 * The characters of a page in reading order, their boxes in page space. The page is read anew
 * without its marks: PDFium puts the whole of an /ActualText where the first text it stands for is.
 */
export function readLetters(doc: PdfDocument, index: number): Letter[] {
  const m = doc.m;
  const unmark = (count: number, at: (i: number) => number) => {
    for (let i = 0; i < count; i++) {
      const object = at(i);
      while (m.FPDFPageObj_RemoveMark(object, m.FPDFPageObj_GetMark(object, 0)));
      unmark(m.FPDFFormObj_CountObjects(object), (j) => m.FPDFFormObj_GetObject(object, j));
    }
  };
  const page = m.FPDF_LoadPage(doc.handle, index);
  unmark(m.FPDFPage_CountObjects(page), (i) => m.FPDFPage_GetObject(page, i));
  const tp = m.FPDFText_LoadPage(page);
  try {
    return lettersOf(doc, page, tp, 0, m.FPDFText_CountChars(tp));
  } finally {
    m.FPDFText_ClosePage(tp);
    m.FPDF_ClosePage(page);
  }
}

export function extractDocumentText(doc: PdfDocument): string[] {
  const out: string[] = [];
  for (let i = 0; i < doc.pageCount; i++) out.push(extractPageText(doc, i));
  return out;
}

interface TextObjectFont {
  /** /BaseFont as PDFium reports it (subset tag stripped by PDFium). */
  baseFont: string;
  family: string;
  embedded: boolean;
}

/** The font of every text object on a page, in content order. */
export function pageTextObjectFonts(doc: PdfDocument, index: number): TextObjectFont[] {
  const m = doc.m;
  const page = doc.page(index);
  const out: TextObjectFont[] = [];
  const n = m.FPDFPage_CountObjects(page);
  for (let i = 0; i < n; i++) {
    const obj = m.FPDFPage_GetObject(page, i);
    if (!obj || m.FPDFPageObj_GetType(obj) !== FPDF_PAGEOBJ_TEXT) continue;
    const font = m.FPDFTextObj_GetFont(obj);
    if (!font) continue;
    out.push({
      baseFont: readUtf8(m, (buf, len) => m.FPDFFont_GetBaseFontName(font, buf, len)),
      family: readUtf8(m, (buf, len) => m.FPDFFont_GetFamilyName(font, buf, len)),
      embedded: m.FPDFFont_GetIsEmbedded(font) === 1,
    });
  }
  return out;
}
