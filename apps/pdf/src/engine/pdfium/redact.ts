/** Redaction: mark text/areas with /Redact annotations and apply (true content removal). */
import { PdfError } from '../errors';
import type { PdfDocument } from './document';
import { readF32, readUtf16, withAlloc, withUtf16, writeF32 } from './memory';
import { readAnnotRect, writeAnnotRect, type Rect } from './links';
import { ANNOT, newAnnotName, readAnnotations, type AnnotationInfo } from './annots';
import { withTextPage } from './text';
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
    const union = quads.reduce((a, r) => ({
      left: Math.min(a.left, r.left),
      bottom: Math.min(a.bottom, r.bottom),
      right: Math.max(a.right, r.right),
      top: Math.max(a.top, r.top),
    }));
    writeAnnotRect(doc, annot, union);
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
export function markAreaRedaction(
  doc: PdfDocument,
  pageIndex: number,
  rect: Rect,
  overlayText?: string,
): number {
  const m = doc.m;
  const page = doc.page(pageIndex);
  const annot = m.EPDFPage_CreateAnnot(page, FPDF_ANNOT_REDACT);
  if (!annot) throw new PdfError('INTERNAL', 'Cannot create redaction');
  try {
    writeAnnotRect(doc, annot, rect);
    withAlloc(m, 32, (q) => {
      [
        rect.left,
        rect.top,
        rect.right,
        rect.top,
        rect.left,
        rect.bottom,
        rect.right,
        rect.bottom,
      ].forEach((v, k) => writeF32(m, q + k * 4, v));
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

function intersects(a: Rect, b: Rect): boolean {
  return (
    Math.min(a.left, a.right) < Math.max(b.left, b.right) &&
    Math.max(a.left, a.right) > Math.min(b.left, b.right) &&
    Math.min(a.bottom, a.top) < Math.max(b.bottom, b.top) &&
    Math.max(a.bottom, a.top) > Math.min(b.bottom, b.top)
  );
}

function redactionRegions(doc: PdfDocument, pageIndex: number): Rect[] {
  const m = doc.m;
  const page = doc.page(pageIndex);
  const regions: Rect[] = [];
  for (let i = 0; i < m.FPDFPage_GetAnnotCount(page); i++) {
    const a = m.FPDFPage_GetAnnot(page, i);
    if (!a) continue;
    try {
      if (m.FPDFAnnot_GetSubtype(a) !== FPDF_ANNOT_REDACT) continue;
      const count = m.FPDFAnnot_CountAttachmentPoints(a);
      if (!count) {
        const r = readAnnotRect(doc, a);
        regions.push({
          left: Math.min(r.left, r.right),
          right: Math.max(r.left, r.right),
          bottom: Math.min(r.bottom, r.top),
          top: Math.max(r.bottom, r.top),
        });
      }
      withAlloc(m, 32, (q) => {
        for (let k = 0; k < count; k++) {
          if (!m.FPDFAnnot_GetAttachmentPoints(a, k, q))
            throw new PdfError('INTERNAL', 'Cannot read redaction area');
          const xs = [0, 2, 4, 6].map((j) => readF32(m, q + j * 4));
          const ys = [1, 3, 5, 7].map((j) => readF32(m, q + j * 4));
          regions.push({
            left: Math.min(...xs),
            right: Math.max(...xs),
            bottom: Math.min(...ys),
            top: Math.max(...ys),
          });
        }
      });
    } finally {
      m.FPDFPage_CloseAnnot(a);
    }
  }
  return regions;
}

/** Remove the entire affected annotation/field, including linked popups and replies. */
function removeSensitiveAnnotations(doc: PdfDocument, regions: Map<number, Rect[]>): void {
  const m = doc.m;
  const strings = (a: number, keys: string[]) =>
    keys.map((key) => readUtf16(m, (b, l) => m.FPDFAnnot_GetStringValue(a, key, b, l))).join('\n');
  const terms = new Set<string>();
  for (const [pageIndex, rects] of regions) {
    withTextPage(doc, pageIndex, (tp) => {
      for (const r of rects) {
        const value = readUtf16(
          m,
          (b, l) => m.FPDFText_GetBoundedText(tp, r.left, r.top, r.right, r.bottom, b, l / 2) * 2,
        ).trim();
        if (value) terms.add(value);
      }
    });
  }
  const records: {
    page: number;
    index: number;
    object: number;
    field: number;
    links: number[];
    remove: boolean;
  }[] = [];
  const removedObjects = new Set<number>();
  const removedFields = new Set<number>();
  for (let p = 0; p < doc.pageCount; p++) {
    const page = doc.page(p);
    for (let i = 0; i < m.FPDFPage_GetAnnotCount(page); i++) {
      const a = m.FPDFPage_GetAnnot(page, i);
      if (!a) continue;
      try {
        const subtype = m.FPDFAnnot_GetSubtype(a);
        if (subtype === FPDF_ANNOT_REDACT) continue;
        const object = m.EPDFAnnot_GetObjectNumber(a);
        const field =
          subtype === ANNOT.WIDGET ? m.EPDFAnnot_GetFormFieldObjectNumber(doc.form, a) : 0;
        const links: number[] = [];
        for (const key of ['IRT', 'Popup', ...(subtype === ANNOT.POPUP ? ['Parent'] : [])]) {
          const linked = m.FPDFAnnot_GetLinkedAnnot(a, key);
          if (linked) {
            links.push(m.EPDFAnnot_GetObjectNumber(linked));
            m.FPDFPage_CloseAnnot(linked);
          }
        }
        let text = strings(a, ['Contents', 'RC', 'T', 'Subj', 'TU', 'V', 'DV', 'RV']);
        if (field) {
          text +=
            '\n' + readUtf16(m, (b, l) => m.EPDFAnnot_GetFormFieldRawValue(doc.form, a, b, l));
          text +=
            '\n' + readUtf16(m, (b, l) => m.FPDFAnnot_GetFormFieldAlternateName(doc.form, a, b, l));
          for (let k = 0; k < m.FPDFAnnot_GetOptionCount(doc.form, a); k++) {
            text += '\n' + readUtf16(m, (b, l) => m.FPDFAnnot_GetOptionLabel(doc.form, a, k, b, l));
          }
        }
        const remove =
          (regions.get(p) ?? []).some((r) => intersects(r, readAnnotRect(doc, a))) ||
          [...terms].some((term) => text.includes(term));
        records.push({ page: p, index: i, object, field, links, remove });
        if (remove && object) removedObjects.add(object);
        if (remove && field) removedFields.add(field);
      } finally {
        m.FPDFPage_CloseAnnot(a);
      }
    }
  }
  // A field can have widgets on several pages, and replies can themselves have replies.
  let changed = true;
  while (changed) {
    changed = false;
    for (const record of records) {
      if (
        !record.remove &&
        ((record.field && removedFields.has(record.field)) ||
          record.links.some((n) => n && removedObjects.has(n)))
      ) {
        record.remove = true;
        if (record.object) removedObjects.add(record.object);
        if (record.field) removedFields.add(record.field);
        changed = true;
      }
      if (record.remove)
        for (const linked of record.links) {
          // Popups must also disappear when only their owning annotation intersects.
          const popup = records.find((r) => r.object === linked && r.links.includes(record.object));
          if (popup && !popup.remove) {
            popup.remove = true;
            removedObjects.add(popup.object);
            changed = true;
          }
        }
    }
  }
  doc.excludeRedactedObjects([...removedObjects, ...removedFields]);
  // Indices are stable until this point; delete backwards on each page.
  for (const record of records.reverse()) {
    if (!record.remove) continue;
    const page = doc.page(record.page);
    if (!m.EPDFPage_RemoveAnnot(page, record.index))
      throw new PdfError('INTERNAL', 'Cannot remove redacted annotation');
  }
}

/** Apply every pending redaction. Returns the number of pages touched. */
export function applyRedactions(doc: PdfDocument, opts: ApplyOptions = {}): number {
  const m = doc.m;
  const touched: number[] = [];
  const regions = new Map<number, Rect[]>();
  for (let p = 0; p < doc.pageCount; p++) {
    const rects = redactionRegions(doc, p);
    if (rects.length) regions.set(p, rects);
  }
  if (!regions.size) return 0;
  removeSensitiveAnnotations(doc, regions);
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
    if (!m.EPDFPage_ApplyRedactions(page))
      throw new PdfError('INTERNAL', `Redaction failed on page ${p + 1}`);
    generateContent(doc, p);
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
  const bmp = renderPage(doc, pageIndex, { scale: dpi / 72, annotations: true, forms: true });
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
