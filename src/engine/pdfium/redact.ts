/** Redaction: mark text/areas with /Redact annotations and apply (true content removal). */
import { PdfError } from '../errors';
import type { PdfDocument } from './document';
import { withAlloc, withUtf16, writeF32 } from './memory';
import { writeAnnotRect, type Rect } from './links';
import { newAnnotName, readAnnotations, type AnnotationInfo } from './annots';
import { renderPage } from './render';
import { createImageObject, generateContent, insertObject } from './objects';

export const FPDF_ANNOT_REDACT = 28;

export interface RedactionMark extends AnnotationInfo {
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
export function markTextRedaction(doc: PdfDocument, pageIndex: number, quads: Rect[], overlayText?: string): number {
  if (!quads.length) throw new PdfError('INVALID_ARGUMENT', 'Nothing to redact');
  const m = doc.m;
  const page = doc.page(pageIndex);
  const annot = m.EPDFPage_CreateAnnot(page, FPDF_ANNOT_REDACT);
  if (!annot) throw new PdfError('INTERNAL', 'Cannot create redaction');
  try {
    const union = quads.reduce((a, r) => ({ left: Math.min(a.left, r.left), bottom: Math.min(a.bottom, r.bottom), right: Math.max(a.right, r.right), top: Math.max(a.top, r.top) }));
    writeAnnotRect(doc, annot, union);
    withAlloc(m, 32, (q) => {
      for (const r of quads) {
        [r.left, r.top, r.right, r.top, r.left, r.bottom, r.right, r.bottom].forEach((v, k) => writeF32(m, q + k * 4, v));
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
export function markAreaRedaction(doc: PdfDocument, pageIndex: number, rect: Rect, overlayText?: string): number {
  const m = doc.m;
  const page = doc.page(pageIndex);
  const annot = m.EPDFPage_CreateAnnot(page, FPDF_ANNOT_REDACT);
  if (!annot) throw new PdfError('INTERNAL', 'Cannot create redaction');
  try {
    writeAnnotRect(doc, annot, rect);
    withAlloc(m, 32, (q) => {
      [rect.left, rect.top, rect.right, rect.top, rect.left, rect.bottom, rect.right, rect.bottom].forEach((v, k) => writeF32(m, q + k * 4, v));
      m.FPDFAnnot_AppendAttachmentPoints(annot, q);
    });
    applyMarkProps(doc, annot, overlayText);
    return m.FPDFPage_GetAnnotIndex(page, annot);
  } finally {
    m.FPDFPage_CloseAnnot(annot);
  }
}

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

export interface ApplyOptions {
  /** Replace each affected page's content with a flattened image (safest). */
  rasterizePages?: boolean;
  /** Resolution for rasterised pages. */
  dpi?: number;
}

/** Apply every pending redaction. Returns the number of pages touched. */
export function applyRedactions(doc: PdfDocument, opts: ApplyOptions = {}): number {
  const m = doc.m;
  const touched: number[] = [];
  for (let p = 0; p < doc.pageCount; p++) {
    const page = doc.page(p);
    const n = m.FPDFPage_GetAnnotCount(page);
    let has = false;
    for (let i = 0; i < n && !has; i++) {
      const a = m.FPDFPage_GetAnnot(page, i);
      if (a) {
        has = m.FPDFAnnot_GetSubtype(a) === FPDF_ANNOT_REDACT;
        m.FPDFPage_CloseAnnot(a);
      }
    }
    if (!has) continue;
    if (!m.EPDFPage_ApplyRedactions(page)) throw new PdfError('INTERNAL', `Redaction failed on page ${p + 1}`);
    m.FPDFPage_GenerateContent(page);
    touched.push(p);
  }
  if (opts.rasterizePages) {
    for (const p of touched) rasterizePage(doc, p, opts.dpi ?? 200);
  }
  return touched.length;
}

/** Replace a page's content with a single image of itself (drops all text/vectors). */
export function rasterizePage(doc: PdfDocument, pageIndex: number, dpi = 200): void {
  const m = doc.m;
  const info = doc.pageInfo(pageIndex);
  const bmp = renderPage(doc, pageIndex, { scale: dpi / 72, annotations: true, forms: false });
  const page = doc.page(pageIndex);
  for (let i = m.FPDFPage_CountObjects(page) - 1; i >= 0; i--) {
    const obj = m.FPDFPage_GetObject(page, i);
    if (obj && m.FPDFPage_RemoveObject(page, obj)) m.FPDFPageObj_Destroy(obj);
  }
  // Annotations were burned into the bitmap; drop them too.
  for (let i = m.FPDFPage_GetAnnotCount(page) - 1; i >= 0; i--) m.FPDFPage_RemoveAnnot(page, i);
  const rotation = info.rotation;
  const rgba = new Uint8Array(bmp.data.buffer, bmp.data.byteOffset, bmp.data.byteLength);
  // The bitmap shows the page as displayed (after /Rotate). Content lives in
  // the unrotated box, so draw the displayed image centred in that box and
  // turn it back by the page rotation.
  const boxW = rotation % 2 ? info.height : info.width;
  const boxH = rotation % 2 ? info.width : info.height;
  const img = createImageObject(
    doc,
    pageIndex,
    { rgba, width: bmp.width, height: bmp.height },
    (boxW - info.width) / 2,
    (boxH - info.height) / 2,
    info.width,
    info.height,
    rotation * 90,
  );
  insertObject(doc, pageIndex, img);
  generateContent(doc, pageIndex);
  doc.releasePage(pageIndex);
}
