// SPDX-License-Identifier: Apache-2.0
/** Link annotations: list, add, remove. */
import { PdfError } from '../errors';
import type { PdfDocument } from './document';
import { readF32, readUtf8, withAlloc, withUtf16, withUtf8, writeF32 } from './memory';
import {
  createPageDestination,
  PDFACTION_GOTO,
  PDFACTION_URI,
  readDest,
  readPlace,
} from './bookmarks';

const FPDF_ANNOT_LINK = 2;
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

type LinkTarget = { pageIndex: number; y?: number } | { uri: string };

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
    } else openPage(doc, annot, target.pageIndex, target.y);
    return m.FPDFPage_GetAnnotIndex(page, annot);
  } finally {
    m.FPDFPage_CloseAnnot(annot);
  }
}

function openPage(doc: PdfDocument, annot: number, pageIndex: number, y?: number): void {
  const { m, handle } = doc;
  const dest = createPageDestination(doc, pageIndex, y);
  const action = m.EPDFAction_CreateGoTo(handle, dest);
  if (!action || !m.EPDFAnnot_SetAction(annot, action))
    throw new PdfError('INTERNAL', 'Cannot set link destination');
  // A /Dest, as Word writes it, goes before the action, and PDFium can only make it a name; a full
  // save takes it out (scrub.ts).
  if (m.FPDFAnnot_HasKey(annot, 'Dest')) {
    let n = m.FPDF_CountNamedDests(handle);
    while (m.FPDF_GetNamedDestByName(handle, `page-link-${n}`)) n++;
    const name = `page-link-${n}`;
    const named = m.EPDFNamedDest_SetDest(handle, name, dest);
    withUtf16(m, named ? name : '', (ptr) => m.FPDFAnnot_SetStringValue(annot, 'Dest', ptr));
  }
}

function openNothing({ m, handle }: PdfDocument, annot: number): void {
  if (m.FPDFAnnot_HasKey(annot, 'Dest'))
    withUtf16(m, '', (ptr) => m.FPDFAnnot_SetStringValue(annot, 'Dest', ptr));
  else m.EPDFAnnot_SetAction(annot, m.EPDFAction_CreateGoToNamed(handle, ''));
}

/** The place in its document that `annot` opens: 0 for a link without one, null for no link. */
function destOf({ m, handle }: PdfDocument, annot: number): number | null {
  const link = m.FPDFAnnot_GetSubtype(annot) === FPDF_ANNOT_LINK && m.FPDFAnnot_GetLink(annot);
  if (!link) return null;
  const action = m.FPDFLink_GetAction(link);
  const goes = action && m.FPDFAction_GetType(action) === PDFACTION_GOTO;
  return m.FPDFLink_GetDest(handle, link) || (goes && m.FPDFAction_GetDest(handle, action)) || 0;
}

/** Every link to a page that `moved` names opens the page it gives. */
export function moveLinks(doc: PdfDocument, moved: ReadonlyMap<number, number>): void {
  const m = doc.m;
  for (let page = 0; page < doc.pageCount; page++)
    for (let i = m.EPDFPage_GetAnnotCountRaw(doc.handle, page) - 1; i >= 0; i--) {
      const annot = m.EPDFPage_GetAnnotRaw(doc.handle, page, i);
      if (!annot) continue;
      const dest = destOf(doc, annot);
      if (dest) {
        const { pageIndex, y } = readDest(doc, dest);
        const to = moved.get(pageIndex!);
        if (to !== undefined) openPage(doc, annot, to, y);
      }
      m.FPDFPage_CloseAnnot(annot);
    }
}

/** `readPlace`, with the place of a /FitH, /FitR or /FitBH destination too. */
function shownPlace(doc: PdfDocument, dest: number): ReturnType<typeof readPlace> {
  const place = readPlace(doc, dest);
  // the number of values (unsigned long), then up to four (float)
  return withAlloc(doc.m, 20, (ptr) => {
    const view = doc.m.FPDFDest_GetView(dest, ptr, ptr + 4);
    const value = (k: number) => readF32(doc.m, ptr + 4 + k * 4);
    // PDFium gives 0 for a height left out (null)
    if (view === 3 || view === 7) return { ...place, y: value(0) || undefined };
    return view === 5 ? { ...place, x: value(0), y: value(3) } : place;
  });
}

/** The page of a copy and the height there that a link to `place` of the source opens. */
export type CopiedPlace = (place: { pageIndex: number; x?: number; y?: number }) => {
  page: number;
  y?: number;
} | null;

/**
 * PDFium's import leaves a link to a page that comes later in the list without a target, and one
 * to a named place without it or with the place of that name in `doc`: the copies of `list` in
 * `doc`, from page `at` on, get theirs back. A link goes to the copy of its page; one to a page left
 * out opens nothing, or in a copy within `doc` that page.
 */
export function mendLinks(
  doc: PdfDocument,
  src: PdfDocument,
  list: number[],
  at: number,
  copied: CopiedPlace = ({ pageIndex, y }) => {
    const k = list.indexOf(pageIndex);
    return k >= 0 ? { page: at + k, y } : src === doc ? { page: pageIndex, y } : null;
  },
): void {
  const m = doc.m;
  list.forEach((page, k) => {
    for (let i = m.EPDFPage_GetAnnotCountRaw(src.handle, page) - 1; i >= 0; i--) {
      const from = m.EPDFPage_GetAnnotRaw(src.handle, page, i);
      const to = m.EPDFPage_GetAnnotRaw(doc.handle, at + k, i);
      const dest = destOf(src, from);
      const now = destOf(doc, to);
      // a name that opens nothing here could be given to another place later (openPage)
      if (now !== null && (dest || m.FPDFAnnot_HasKey(to, 'Dest'))) {
        const place = dest ? shownPlace(src, dest) : { pageIndex: -1 };
        const target = place.pageIndex >= 0 && copied(place);
        if (!target) openNothing(doc, to);
        else if (!now || readPlace(doc, now).pageIndex !== target.page)
          openPage(doc, to, target.page, target.y);
      }
      m.FPDFPage_CloseAnnot(from);
      m.FPDFPage_CloseAnnot(to);
    }
  });
}

export function removeAnnotation(doc: PdfDocument, pageIndex: number, annotIndex: number): void {
  const page = doc.page(pageIndex);
  if (!doc.m.FPDFPage_RemoveAnnot(page, annotIndex))
    throw new PdfError('NOT_FOUND', 'No such annotation');
}
