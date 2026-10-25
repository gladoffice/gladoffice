// SPDX-License-Identifier: Apache-2.0
/** Link annotations: list, add, remove. */
import { PdfError } from '../errors';
import type { PdfDocument } from './document';
import { readF32, readUtf8, withAlloc, withUtf8, writeF32 } from './memory';
import { createPageDestination, PDFACTION_GOTO, PDFACTION_URI } from './bookmarks';

export const FPDF_ANNOT_LINK = 2;
/** /F Print. */
const FPDF_ANNOT_FLAG_PRINT = 4;

export interface Rect {
  left: number;
  bottom: number;
  right: number;
  top: number;
}

export interface PageLink {
  /** Annotation index on the page. */
  index: number;
  rect: Rect;
  pageIndex?: number;
  uri?: string;
}

export type LinkTarget = { pageIndex: number; y?: number } | { uri: string };

export function readAnnotRect(doc: PdfDocument, annot: number): Rect {
  const m = doc.m;
  return withAlloc(m, 16, (ptr) => {
    m.FPDFAnnot_GetRect(annot, ptr);
    return {
      left: readF32(m, ptr),
      top: readF32(m, ptr + 4),
      right: readF32(m, ptr + 8),
      bottom: readF32(m, ptr + 12),
    };
  });
}

export function writeAnnotRect(doc: PdfDocument, annot: number, rect: Rect): boolean {
  const m = doc.m;
  return withAlloc(m, 16, (ptr) => {
    writeF32(m, ptr, Math.min(rect.left, rect.right));
    // FS_RECTF is left, top, right, bottom (public/fpdfview.h).
    writeF32(m, ptr + 4, Math.max(rect.bottom, rect.top));
    writeF32(m, ptr + 8, Math.max(rect.left, rect.right));
    writeF32(m, ptr + 12, Math.min(rect.bottom, rect.top));
    return m.FPDFAnnot_SetRect(annot, ptr);
  });
}

export function readLinks(doc: PdfDocument, pageIndex: number): PageLink[] {
  const m = doc.m;
  const page = doc.page(pageIndex);
  const out: PageLink[] = [];
  const n = m.FPDFPage_GetAnnotCount(page);
  for (let i = 0; i < n; i++) {
    const annot = m.FPDFPage_GetAnnot(page, i);
    if (!annot) continue;
    try {
      if (m.FPDFAnnot_GetSubtype(annot) !== FPDF_ANNOT_LINK) continue;
      const entry: PageLink = { index: i, rect: readAnnotRect(doc, annot) };
      const link = m.FPDFAnnot_GetLink(annot);
      if (link) {
        const dest = m.FPDFLink_GetDest(doc.handle, link);
        if (dest) entry.pageIndex = m.FPDFDest_GetDestPageIndex(doc.handle, dest);
        const action = m.FPDFLink_GetAction(link);
        if (action) {
          const type = m.FPDFAction_GetType(action);
          if (type === PDFACTION_URI) {
            entry.uri = readUtf8(m, (buf, len) =>
              m.FPDFAction_GetURIPath(doc.handle, action, buf, len),
            );
          } else if (type === PDFACTION_GOTO && entry.pageIndex === undefined) {
            const d = m.FPDFAction_GetDest(doc.handle, action);
            if (d) entry.pageIndex = m.FPDFDest_GetDestPageIndex(doc.handle, d);
          }
        }
      }
      out.push(entry);
    } finally {
      m.FPDFPage_CloseAnnot(annot);
    }
  }
  return out;
}

/** Add a link annotation covering `rect` (user space). Returns its annotation index. */
export function addLink(
  doc: PdfDocument,
  pageIndex: number,
  rect: Rect,
  target: LinkTarget,
): number {
  const m = doc.m;
  const page = doc.page(pageIndex);
  const annot = m.EPDFPage_CreateAnnot(page, FPDF_ANNOT_LINK);
  if (!annot) throw new PdfError('INTERNAL', 'Cannot create link annotation');
  try {
    if (!writeAnnotRect(doc, annot, rect))
      throw new PdfError('INTERNAL', 'FPDFAnnot_SetRect failed');
    m.FPDFAnnot_SetFlags(annot, FPDF_ANNOT_FLAG_PRINT);
    if ('uri' in target) {
      const ok = withUtf8(m, target.uri, (ptr) => m.FPDFAnnot_SetURI(annot, ptr));
      if (!ok) {
        const action = m.EPDFAction_CreateURI(doc.handle, target.uri);
        if (!action || !m.EPDFAnnot_SetAction(annot, action))
          throw new PdfError('INTERNAL', 'Cannot set link URI');
      }
    } else {
      const dest = createPageDestination(doc, target.pageIndex, target.y);
      const action = m.EPDFAction_CreateGoTo(doc.handle, dest);
      if (!action || !m.EPDFAnnot_SetAction(annot, action))
        throw new PdfError('INTERNAL', 'Cannot set link destination');
    }
    return m.FPDFPage_GetAnnotIndex(page, annot);
  } finally {
    m.FPDFPage_CloseAnnot(annot);
  }
}

export function removeAnnotation(doc: PdfDocument, pageIndex: number, annotIndex: number): void {
  const page = doc.page(pageIndex);
  if (!doc.m.FPDFPage_RemoveAnnot(page, annotIndex))
    throw new PdfError('NOT_FOUND', 'No such annotation');
}
