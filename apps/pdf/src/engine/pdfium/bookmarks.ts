// SPDX-License-Identifier: Apache-2.0
/** Read and rewrite the document outline (bookmarks). */
import { PdfError } from '../errors';
import type { PdfDocument } from './document';
import { readUtf16, readUtf8, withUtf16 } from './memory';

export interface Bookmark {
  title: string;
  /** Target page (0-based) for GoTo destinations; null for URI or none. */
  pageIndex: number | null;
  /** Vertical position on the page (PDF user space, y up), when known. */
  y?: number;
  uri?: string;
  children: Bookmark[];
}

/** FPDFAction_GetType values. */
export const PDFACTION_GOTO = 1;
export const PDFACTION_URI = 3;

function readAction(doc: PdfDocument, action: number): Pick<Bookmark, 'pageIndex' | 'uri'> {
  const m = doc.m;
  const type = m.FPDFAction_GetType(action);
  if (type === PDFACTION_URI) {
    return {
      pageIndex: null,
      uri: readUtf8(m, (buf, len) => m.FPDFAction_GetURIPath(doc.handle, action, buf, len)),
    };
  }
  if (type === PDFACTION_GOTO) {
    const dest = m.FPDFAction_GetDest(doc.handle, action);
    if (dest) return { pageIndex: m.FPDFDest_GetDestPageIndex(doc.handle, dest) };
  }
  return { pageIndex: null };
}

function readNode(doc: PdfDocument, bm: number): Bookmark {
  const m = doc.m;
  const title = readUtf16(m, (buf, len) => m.FPDFBookmark_GetTitle(bm, buf, len));
  let target: Pick<Bookmark, 'pageIndex' | 'uri'> = { pageIndex: null };
  const dest = m.FPDFBookmark_GetDest(doc.handle, bm);
  if (dest) target = { pageIndex: m.FPDFDest_GetDestPageIndex(doc.handle, dest) };
  else {
    const action = m.FPDFBookmark_GetAction(bm);
    if (action) target = readAction(doc, action);
  }
  return { title, ...target, children: readChildren(doc, bm) };
}

function readChildren(doc: PdfDocument, parent: number): Bookmark[] {
  const m = doc.m;
  const out: Bookmark[] = [];
  let bm = m.FPDFBookmark_GetFirstChild(doc.handle, parent);
  let guard = 0;
  while (bm && guard++ < 10000) {
    out.push(readNode(doc, bm));
    bm = m.FPDFBookmark_GetNextSibling(doc.handle, bm);
  }
  return out;
}

export function readBookmarks(doc: PdfDocument): Bookmark[] {
  return readChildren(doc, 0);
}

/** A GoTo destination pointing at the top of a page (or `y` when given). */
export function createPageDestination(doc: PdfDocument, pageIndex: number, y?: number): number {
  if (pageIndex < 0 || pageIndex >= doc.pageCount) {
    throw new PdfError('INVALID_ARGUMENT', `Page index ${pageIndex} out of range`);
  }
  const page = doc.page(pageIndex);
  const top = y ?? doc.pageInfo(pageIndex).height;
  return doc.m.EPDFDest_CreateXYZ(page, false, 0, true, top, false, 0);
}

function writeNode(doc: PdfDocument, parent: number, node: Bookmark): void {
  const m = doc.m;
  const bm = withUtf16(m, node.title, (ptr) => m.EPDFBookmark_AppendChild(doc.handle, parent, ptr));
  if (!bm) throw new PdfError('INTERNAL', 'EPDFBookmark_AppendChild failed');
  if (node.uri) {
    const action = m.EPDFAction_CreateURI(doc.handle, node.uri);
    if (action) m.EPDFBookmark_SetAction(doc.handle, bm, action);
  } else if (node.pageIndex !== null && node.pageIndex >= 0 && node.pageIndex < doc.pageCount) {
    const dest = createPageDestination(doc, node.pageIndex, node.y);
    if (dest) m.EPDFBookmark_SetDest(doc.handle, bm, dest);
  }
  for (const child of node.children) writeNode(doc, bm, child);
}

/** Replace the whole outline. */
export function writeBookmarks(doc: PdfDocument, list: Bookmark[]): void {
  if (!doc.m.EPDFBookmark_Clear(doc.handle))
    throw new PdfError('INTERNAL', 'EPDFBookmark_Clear failed');
  for (const node of list) writeNode(doc, 0, node);
}
