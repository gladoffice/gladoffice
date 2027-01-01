// SPDX-License-Identifier: Apache-2.0
import type { WrappedPdfiumModule } from '@embedpdf/pdfium';

/** What the font draws for a character written with SetText: its outline, '' for nothing. */
function glyphOutline(m: WrappedPdfiumModule, font: number, char: number): string {
  const path = m.FPDFFont_GetGlyphPath(font, char, 1);
  const count = path ? m.FPDFGlyphPath_CountGlyphSegments(path) : 0;
  const point = m.pdfium.wasmExports.malloc(8);
  let outline = '';
  for (let i = 0; i < count; i++) {
    m.FPDFPathSegment_GetPoint(m.FPDFGlyphPath_GetGlyphPathSegment(path, i), point, point + 4);
    outline += `${m.pdfium.getValue(point, 'float')},${m.pdfium.getValue(point + 4, 'float')} `;
  }
  m.pdfium.wasmExports.free(point);
  return outline;
}

export function hasFontProgram(m: WrappedPdfiumModule, font: number): boolean {
  if (m.FPDFFont_GetIsEmbedded(font) !== 1) return false;
  const size = m.pdfium.wasmExports.malloc(4);
  try {
    return m.FPDFFont_GetFontData(font, 0, 0, size) && m.pdfium.getValue(size, 'i32') > 0;
  } finally {
    m.pdfium.wasmExports.free(size);
  }
}

/**
 * What a font draws for the letters it lacks. Nothing in the file says it: a subset keeps the
 * code and draws nothing, or .notdef, and .notdef may look like anything. But all the letters
 * it stands for look the same, which no more than a few letters of a font do (I and l; A, a
 * and their like in small capitals).
 */
const missingOutlines = new Map<number, Set<string>>();

function missingOutlinesOf(m: WrappedPdfiumModule, font: number): Set<string> {
  const known = missingOutlines.get(font);
  if (known) return known;
  const uses = new Map<string, number>([[glyphOutline(m, font, 0), 4]]);
  for (let c = 0x21; c <= 0xff; c++) {
    const outline = glyphOutline(m, font, c);
    uses.set(outline, (uses.get(outline) ?? 0) + 1);
  }
  const missing = new Set([...uses].filter(([, n]) => n > 3).map(([outline]) => outline));
  // a Type 3 font has no outlines, so nothing drawn says nothing there
  if (hasFontProgram(m, font)) missing.add('');
  else missing.delete('');
  missingOutlines.set(font, missing);
  return missing;
}

/** Whether a font that maps `ch` to a code has no glyph for it. */
export function lacksGlyph(m: WrappedPdfiumModule, font: number, ch: string): boolean {
  // a joiner draws nothing in any font
  if (/\p{Cf}/u.test(ch)) return false;
  return missingOutlinesOf(m, font).has(glyphOutline(m, font, ch.codePointAt(0)!));
}

/** PDFium reuses freed font pointers across documents. */
export const resetMissingGlyphs = (): void => missingOutlines.clear();

const ENCODINGS = ['macintosh', 'windows-1252'].map((label) => new TextDecoder(label));

/**
 * Whether `text` is only what an encoding has at `code`: PDFium reads a glyph without text so, by
 * the font's Mac or Windows encoding.
 */
export const readsAsCode = (text: string, code: number): boolean =>
  // the code of a composite font is a glyph number, of any size
  code < 256 && ENCODINGS.some((encoding) => encoding.decode(Uint8Array.of(code)) === text);

/**
 * Whether a font numbers its letters as it likes: LibreOffice gives a simple font's glyphs the
 * codes 1, 2, 3…, whatever letter ASCII has there. `texts` is what the codes read as.
 */
export function numbersItsLetters(texts: Array<string | null>): boolean {
  return texts.some((text, code) => {
    const ascii = String.fromCharCode(code);
    const read = text?.trim().toLowerCase(); // PDFium may add a space after a word
    return !!read && /[0-9A-Za-z]/.test(ascii) && read !== ascii.toLowerCase();
  });
}
