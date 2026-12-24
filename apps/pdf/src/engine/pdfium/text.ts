// SPDX-License-Identifier: Apache-2.0
/** Text extraction helpers built on FPDFText_*; also used by search (M4). */
import type { PdfDocument } from './document';
import type { Rect } from './links';
import { readF32, readF64, readUtf8, withAlloc } from './memory';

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

/**
 * The characters of a page in reading order, '' for one without a letter, and their boxes in
 * page space: of the ink, or of the place it takes for a space or a letter without ink. Null
 * where PDFium knows none. They are the letters that the page's contents draw, not an /ActualText,
 * all of which PDFium puts where the first of its texts is: a page of its own is read, without marks.
 */
export function readLetters(doc: PdfDocument, index: number): { text: string; box: Rect | null }[] {
  const m = doc.m;
  const unmark = (count: number, at: (i: number) => number) => {
    for (let i = 0; i < count; i++) {
      const object = at(i);
      while (m.FPDFPageObj_RemoveMark(object, m.FPDFPageObj_GetMark(object, 0)));
      if (m.FPDFPageObj_GetType(object) === FPDF_PAGEOBJ_FORM)
        unmark(m.FPDFFormObj_CountObjects(object), (j) => m.FPDFFormObj_GetObject(object, j));
    }
  };
  const page = m.FPDF_LoadPage(doc.handle, index);
  unmark(m.FPDFPage_CountObjects(page), (i) => m.FPDFPage_GetObject(page, i));
  const tp = m.FPDFText_LoadPage(page);
  try {
    return withAlloc(m, 32, (p) =>
      Array.from({ length: Math.max(0, m.FPDFText_CountChars(tp)) }, (_, i) => {
        const code = m.FPDFText_GetUnicode(tp, i);
        const text = code && code <= 0x10ffff ? String.fromCodePoint(code) : '';
        if (text.trim() && m.FPDFText_GetCharBox(tp, i, p, p + 8, p + 16, p + 24)) {
          const [left, right, bottom, top] = [0, 8, 16, 24].map((at) => readF64(m, p + at)) as Box;
          if (right > left && top - bottom > NO_INK)
            return { text, box: { left, right, bottom, top } };
        }
        if (!m.FPDFText_GetLooseCharBox(tp, i, p)) return { text, box: null };
        const [left, top, right, bottom] = [0, 4, 8, 12].map((at) => readF32(m, p + at)) as Box;
        return { text, box: { left, right, bottom, top } };
      }),
    );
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
