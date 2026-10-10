// SPDX-License-Identifier: Apache-2.0
import type { PdfDocument } from '../pdfium/document';
import { readF32, readI32, readUtf16, withAlloc, withUtf16, writeF32 } from '../pdfium/memory';
import { ANNOT } from '../pdfium/annots';

/** PDFium transforms annotation rectangles, but its geometry arrays need the same scale. */
export function scaleAnnotationGeometry(doc: PdfDocument, page: number, scale: number): void {
  const { m } = doc;
  const scaleBuffer = (ptr: number, floats: number) => {
    for (let i = 0; i < floats; i++) writeF32(m, ptr + i * 4, readF32(m, ptr + i * 4) * scale);
  };
  for (let i = 0; i < m.FPDFPage_GetAnnotCount(page); i++) {
    const annot = m.FPDFPage_GetAnnot(page, i);
    if (!annot) continue;
    try {
      for (let q = 0; q < m.FPDFAnnot_CountAttachmentPoints(annot); q++) {
        withAlloc(m, 32, (ptr) => {
          if (!m.FPDFAnnot_GetAttachmentPoints(annot, q, ptr)) return;
          scaleBuffer(ptr, 8);
          m.FPDFAnnot_SetAttachmentPoints(annot, q, ptr);
        });
      }
      const subtype = m.FPDFAnnot_GetSubtype(annot);
      withAlloc(m, 12, (ptr) => {
        if (m.FPDFAnnot_GetBorder(annot, ptr, ptr + 4, ptr + 8))
          m.FPDFAnnot_SetBorder(
            annot,
            readF32(m, ptr) * scale,
            readF32(m, ptr + 4) * scale,
            readF32(m, ptr + 8) * scale,
          );
        const style = m.EPDFAnnot_GetBorderStyle(annot, ptr);
        if (style > 0) m.EPDFAnnot_SetBorderStyle(annot, style, readF32(m, ptr) * scale);
      });
      const dashCount = m.EPDFAnnot_GetBorderDashPatternCount(annot);
      if (dashCount > 0)
        withAlloc(m, dashCount * 4, (ptr) => {
          if (!m.EPDFAnnot_GetBorderDashPattern(annot, ptr, dashCount)) return;
          scaleBuffer(ptr, dashCount);
          m.EPDFAnnot_SetBorderDashPattern(annot, ptr, dashCount);
        });
      withAlloc(m, 16, (ptr) => {
        if (!m.EPDFAnnot_GetRectangleDifferences(annot, ptr, ptr + 4, ptr + 8, ptr + 12)) return;
        m.EPDFAnnot_SetRectangleDifferences(
          annot,
          readF32(m, ptr) * scale,
          readF32(m, ptr + 4) * scale,
          readF32(m, ptr + 8) * scale,
          readF32(m, ptr + 12) * scale,
        );
      });
      if (subtype === ANNOT.FREETEXT || subtype === ANNOT.WIDGET) {
        // Keep arbitrary embedded font names when a local default appearance exists.
        const da = readUtf16(m, (ptr, length) =>
          m.FPDFAnnot_GetStringValue(annot, 'DA', ptr, length),
        );
        if (da) {
          const scaled = da.replace(
            /(\/[\w.#-]+\s+)([-+]?(?:\d*\.)?\d+)(\s+Tf\b)/g,
            (_match, font: string, size: string, operator: string) =>
              `${font}${Number(size) * scale}${operator}`,
          );
          withUtf16(m, scaled, (ptr) => m.FPDFAnnot_SetStringValue(annot, 'DA', ptr));
        } else
          withAlloc(m, 20, (ptr) => {
            if (!m.EPDFAnnot_GetDefaultAppearance(annot, ptr, ptr + 4, ptr + 8, ptr + 12, ptr + 16))
              return;
            const font = readI32(m, ptr);
            if (font >= 0)
              m.EPDFAnnot_SetDefaultAppearance(
                annot,
                font,
                readF32(m, ptr + 4) * scale,
                readI32(m, ptr + 8),
                readI32(m, ptr + 12),
                readI32(m, ptr + 16),
              );
          });
      }
      if (subtype === ANNOT.LINE) {
        withAlloc(m, 16, (ptr) => {
          if (!m.FPDFAnnot_GetLine(annot, ptr, ptr + 8)) return;
          scaleBuffer(ptr, 4);
          m.EPDFAnnot_SetLine(annot, ptr, ptr + 8);
        });
      }
      if (subtype === ANNOT.POLYGON || subtype === ANNOT.POLYLINE) {
        const count = m.FPDFAnnot_GetVertices(annot, 0, 0);
        if (count > 0)
          withAlloc(m, count * 8, (ptr) => {
            m.FPDFAnnot_GetVertices(annot, ptr, count);
            scaleBuffer(ptr, count * 2);
            m.EPDFAnnot_SetVertices(annot, ptr, count);
          });
      }
      if (subtype === ANNOT.INK) {
        const strokes: number[][] = [];
        for (let stroke = 0; stroke < m.FPDFAnnot_GetInkListCount(annot); stroke++) {
          const count = m.FPDFAnnot_GetInkListPath(annot, stroke, 0, 0);
          if (count <= 0) continue;
          strokes.push(
            withAlloc(m, count * 8, (ptr) => {
              m.FPDFAnnot_GetInkListPath(annot, stroke, ptr, count);
              return Array.from({ length: count * 2 }, (_, k) => readF32(m, ptr + k * 4) * scale);
            }),
          );
        }
        m.FPDFAnnot_RemoveInkList(annot);
        for (const values of strokes)
          withAlloc(m, values.length * 4, (ptr) => {
            values.forEach((value, k) => writeF32(m, ptr + k * 4, value));
            m.FPDFAnnot_AddInkStroke(annot, ptr, values.length / 2);
          });
      }
      if (subtype === ANNOT.FREETEXT) {
        const count = m.EPDFAnnot_GetCalloutLineCount(annot);
        if (count > 0)
          withAlloc(m, count * 8, (ptr) => {
            m.EPDFAnnot_GetCalloutLine(annot, ptr, count);
            scaleBuffer(ptr, count * 2);
            m.EPDFAnnot_SetCalloutLine(annot, ptr, count);
          });
      }
    } finally {
      m.FPDFPage_CloseAnnot(annot);
    }
  }
  m.FPDFPage_TransformAnnots(page, scale, 0, 0, scale, 0, 0);
}
