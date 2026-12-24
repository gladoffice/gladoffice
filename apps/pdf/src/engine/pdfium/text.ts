// SPDX-License-Identifier: Apache-2.0
/** Text extraction helpers built on FPDFText_*; also used by search (M4). */
import type { PdfDocument } from './document';
import type { Rect } from './links';
import type { Matrix } from './page-images';
import { readF32, readF64, readUtf8, withAlloc } from './memory';

/** FPDFPageObj_GetType values. */
export const FPDF_PAGEOBJ_TEXT = 1;
export const FPDF_PAGEOBJ_PATH = 2;
export const FPDF_PAGEOBJ_IMAGE = 3;
export const FPDF_PAGEOBJ_FORM = 5;

type Box = [number, number, number, number];
/** The text render mode without ink, and from four on the same with the text added to the clip. */
const INVISIBLE = 3;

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

/** A character of a page. */
export interface Letter {
  text: string;
  /**
   * In page space: of the ink; for a space, and for invisible text, which has none, of the place
   * it takes. Null where PDFium knows none.
   */
  box: Rect | null;
  /** The unit square onto the place it takes, ascent to descent, however the text is turned. */
  place: Matrix;
  /** Invisible text, as OCR lays it over a scan. */
  hidden: boolean;
}

/** Where a character is: all that marks, covers or finds text asks here. */
export function letterAt({ m }: PdfDocument, textPage: number, index: number): Letter {
  return withAlloc(m, 32, (p) => {
    const code = m.FPDFText_GetUnicode(textPage, index);
    const text = code && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    const object = m.FPDFText_GetTextObject(textPage, index);
    const hidden = !!object && m.FPDFTextObj_GetTextRenderMode(object) % 4 === INVISIBLE;
    let box: Rect | null = null;
    if (m.FPDFText_GetLooseCharBox(textPage, index, p)) {
      const [left, top, right, bottom] = [0, 4, 8, 12].map((at) => readF32(m, p + at)) as Box;
      box = { left, right, bottom, top };
    }
    const { left = 0, bottom = 0, right = 0, top = 0 } = box ?? {};
    let place: Matrix = [right - left, 0, 0, top - bottom, left, bottom];
    const font = object && m.FPDFTextObj_GetFont(object);
    const size = m.FPDFText_GetFontSize(textPage, index);
    if (
      box &&
      font &&
      m.FPDFFont_GetAscent(font, size, p + 24) &&
      m.FPDFFont_GetDescent(font, size, p + 28) &&
      m.FPDFText_GetMatrix(textPage, index, p)
    ) {
      const [a, b, x, y] = [0, 4, 8, 12].map((at) => readF32(m, p + at)) as Box;
      const high = readF32(m, p + 24) - readF32(m, p + 28);
      const [c, d] = [x * high, y * high];
      // the loose box is the one around the place, so the advance is what the height leaves of it
      const wide =
        Math.abs(a) > Math.abs(b)
          ? (right - left - Math.abs(c)) / Math.abs(a)
          : (top - bottom - Math.abs(d)) / Math.abs(b);
      const [e, f] = [left + right - a * wide - c, bottom + top - b * wide - d];
      if (Number.isFinite(wide)) place = [a * wide, b * wide, c, d, e / 2, f / 2];
    }
    if (
      text.trim() &&
      !hidden &&
      m.FPDFText_GetCharBox(textPage, index, p, p + 8, p + 16, p + 24)
    ) {
      const [left, right, bottom, top] = [0, 8, 16, 24].map((at) => readF64(m, p + at)) as Box;
      if (right > left && top > bottom) box = { left, right, bottom, top };
    }
    return { text, box, place, hidden };
  });
}

/**
 * The characters of a page in reading order. The page is read anew without its marks: PDFium
 * puts the whole of an /ActualText where the first text it stands for is.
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
    const count = Math.max(0, m.FPDFText_CountChars(tp));
    return Array.from({ length: count }, (_, i) => letterAt(doc, tp, i));
  } finally {
    m.FPDFText_ClosePage(tp);
    m.FPDF_ClosePage(page);
  }
}

/**
 * The boxes of letters run together into one bar per line: glyph boxes leave gaps and differ in
 * height. For black boxes only one mark's, so two nearby marks never black out the unselected
 * space between them.
 */
export function lineBoxes(regions: Rect[]): Rect[] {
  const boxes: Rect[] = [];
  for (const r of [...regions].sort((a, b) => a.left - b.left)) {
    const line = boxes.find(
      (b) =>
        Math.min(b.top, r.top) > Math.max(b.bottom, r.bottom) &&
        r.left - b.right < Math.max(b.top - b.bottom, r.top - r.bottom),
    );
    if (!line) boxes.push({ ...r });
    else {
      line.bottom = Math.min(line.bottom, r.bottom);
      line.right = Math.max(line.right, r.right);
      line.top = Math.max(line.top, r.top);
    }
  }
  return boxes;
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
