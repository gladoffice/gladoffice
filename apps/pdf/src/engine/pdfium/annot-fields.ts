// SPDX-License-Identifier: Apache-2.0
/** Annotation dictionary values: strings, colours and /DA, shared by annotations and form fields. */
import { escapeText } from '@gladoffice/ooxml-repair/xml';
import type { PdfDocument } from './document';
import { readF32, readI32, readUtf16, withAlloc, withUtf16 } from './memory';

export interface RGB {
  r: number;
  g: number;
  b: number;
}

/** EPDF colour slots. */
export const COLOR_STROKE = 0;
export const COLOR_INTERIOR = 1;
export const COLOR_TEXT = 3;

export function str(doc: PdfDocument, annot: number, key: string): string {
  const m = doc.m;
  return readUtf16(m, (buf, len) => m.FPDFAnnot_GetStringValue(annot, key, buf, len));
}

export function setStr(doc: PdfDocument, annot: number, key: string, value: string): void {
  withUtf16(doc.m, value, (ptr) => doc.m.FPDFAnnot_SetStringValue(annot, key, ptr));
}

/** The text, also in the formatted copy that viewers show, which would keep the old words. */
export function setContents(doc: PdfDocument, annot: number, contents: string): void {
  setStr(doc, annot, 'Contents', contents);
  const text = escapeText(contents).replace(/\r\n?|\n/g, '</p><p>');
  const rich = `<body xmlns="http://www.w3.org/1999/xhtml"><p>${text}</p></body>`;
  if (doc.m.FPDFAnnot_HasKey(annot, 'RC')) setStr(doc, annot, 'RC', rich);
}

export function readColor(doc: PdfDocument, annot: number, slot: number): RGB | null {
  const m = doc.m;
  return withAlloc(m, 16, (p) => {
    if (!m.EPDFAnnot_GetColor(annot, slot, p, p + 4, p + 8)) return null;
    const r = readI32(m, p);
    const g = readI32(m, p + 4);
    const b = readI32(m, p + 8);
    return { r, g, b };
  });
}

export function setColor(
  doc: PdfDocument,
  annot: number,
  slot: number,
  c: RGB | null | undefined,
): void {
  if (c === undefined) return;
  if (c === null) {
    doc.m.EPDFAnnot_ClearColor(annot, slot);
    return;
  }
  doc.m.EPDFAnnot_SetColor(annot, slot, c.r & 255, c.g & 255, c.b & 255);
}

export function defaultAppearance(doc: PdfDocument, annot: number) {
  const m = doc.m;
  return withAlloc(m, 20, (p) =>
    m.EPDFAnnot_GetDefaultAppearance(annot, p, p + 4, p + 8, p + 12, p + 16)
      ? {
          font: readI32(m, p),
          size: readF32(m, p + 4),
          color: { r: readI32(m, p + 8), g: readI32(m, p + 12), b: readI32(m, p + 16) },
        }
      : null,
  );
}
