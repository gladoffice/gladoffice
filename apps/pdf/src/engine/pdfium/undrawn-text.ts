// SPDX-License-Identifier: Apache-2.0
/**
 * PDFium draws a field or a text box in its own font and leaves out, silently, the characters
 * that font lacks (docs/spec/editors/pdf.md, Text in any script). Whoever has it draw one notes
 * what is missing here; every operation ends with `drawUndrawnText`, before the document is saved.
 */
import type { PdfDocument } from './document';
import { readUtf16 } from './memory';
import type { RGB } from './annot-fields';

export type UndrawnText =
  FieldText | { pageIndex: number; text: string; layout: 'stamp'; color: RGB; typed: true };
interface FieldText {
  pageIndex: number;
  /** The text shown; for `rows` a list's labels, from the first one in view. */
  text: string | string[];
  layout: 'line' | 'lines' | 'comb' | 'rows';
  /** The font size; 0 fits the box. */
  size: number;
  /** Text just typed must have a font; text the file already had shows `?` instead. */
  typed: boolean;
  /** Stores `text` and has PDFium draw it. */
  render(annot: number, text: string): void;
}

export function appearanceOf(doc: PdfDocument, annot: number): string {
  return readUtf16(doc.m, (buf, len) => doc.m.FPDFAnnot_GetAP(annot, 0, buf, len));
}

/** Whether the strings PDFium wrote hold every character of `text`. */
export function drawnFully(appearance: string, text: string): boolean {
  const drawn = [...appearance.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/gs)]
    .map((match) => match[1]!.replace(/\\(.)/gs, '$1'))
    .join('');
  const count = (s: string) => s.replace(/[\s\p{Cc}\p{Cf}]/gu, '').length;
  // a CID font has two bytes for each, and zeros for one it lacks
  return drawn.length > text.length
    ? drawn.length >= 2 * count(text) && !/^(?:..)*?\0\0/s.test(drawn)
    : count(drawn) >= count(text);
}

/** Note what PDFium left out of the appearance it has just drawn for `annot`. */
export function noteUndrawnText(doc: PdfDocument, annot: number, drawing: UndrawnText): void {
  const id = doc.m.EPDFAnnot_GetObjectNumber(annot);
  doc.undrawnText.delete(id);
  const text = [drawing.text].flat().join('');
  if (/\P{ASCII}/u.test(text) && !drawnFully(appearanceOf(doc, annot), text))
    doc.undrawnText.set(id, drawing);
}

/** Draw what was noted, in fonts of our own; throws `FallbackFontError` when there is none. */
export async function drawUndrawnText(doc: PdfDocument): Promise<void> {
  if (doc.undrawnText.size) await (await import('./missing-text')).drawMissingText(doc);
}
