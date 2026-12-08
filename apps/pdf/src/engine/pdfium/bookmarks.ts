// SPDX-License-Identifier: Apache-2.0
/** Read and rewrite the document outline (bookmarks). */
import { PdfError } from '../errors';
import type { PdfDocument } from './document';
import { readF32, readI32, readUtf16, readUtf8, withAlloc, withUtf16 } from './memory';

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
/** FPDFDest_GetView values whose one parameter is the top. */
const PDFDEST_VIEW_FITH = 3;
const PDFDEST_VIEW_FITBH = 7;

type Target = Pick<Bookmark, 'pageIndex' | 'y' | 'uri'>;

/** The page and, when the destination sets one, the vertical position, so a rewrite keeps it. */
function readDest(doc: PdfDocument, dest: number): Target {
  const m = doc.m;
  const pageIndex = m.FPDFDest_GetDestPageIndex(doc.handle, dest);
  // hasX, hasY, hasZoom (FPDF_BOOL), then x, y, zoom (float)
  const xyz = withAlloc(m, 24, (ptr) =>
    m.FPDFDest_GetLocationInPage(dest, ptr, ptr + 4, ptr + 8, ptr + 12, ptr + 16, ptr + 20) &&
    readI32(m, ptr + 4)
      ? readF32(m, ptr + 16)
      : undefined,
  );
  // GetLocationInPage answers only for /XYZ; /FitH and /FitBH (Word's outlines) carry the top as
  // their one parameter: view type, then the count at ptr and up to four floats after it
  const top =
    xyz ??
    withAlloc(m, 20, (ptr) => {
      const view = m.FPDFDest_GetView(dest, ptr, ptr + 4);
      return (view === PDFDEST_VIEW_FITH || view === PDFDEST_VIEW_FITBH) && readI32(m, ptr) >= 1
        ? readF32(m, ptr + 4)
        : undefined;
    });
  const y = top === undefined || Number.isNaN(top) ? undefined : Math.round(top * 100) / 100;
  return y === undefined ? { pageIndex } : { pageIndex, y };
}

function readAction(doc: PdfDocument, action: number): Target {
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
    if (dest) return readDest(doc, dest);
  }
  return { pageIndex: null };
}

/**
 * What an outline read holds at most: a malformed or hostile PDF may nest bookmarks without end,
 * and reading and the panel recurse. An outline past these is read in part and never rewritten
 * from that part (retro review 2026-12-02).
 */
export const MAX_OUTLINE_NODES = 10000;
export const MAX_OUTLINE_DEPTH = 64;

/** Bookmarks read so far, and whether a limit cut the read short. */
interface OutlineBudget {
  nodes: number;
  complete: boolean;
}

/** Walk `parent`'s children within the budget; `visit` reads each one (`null`: only count). */
function walkChildren<T>(
  doc: PdfDocument,
  parent: number,
  depth: number,
  budget: OutlineBudget,
  visit: ((bm: number) => T) | null,
): T[] {
  const m = doc.m;
  const out: T[] = [];
  let bm = m.FPDFBookmark_GetFirstChild(doc.handle, parent);
  if (bm && depth >= MAX_OUTLINE_DEPTH) budget.complete = false;
  else
    while (bm) {
      if (budget.nodes >= MAX_OUTLINE_NODES) {
        budget.complete = false;
        break;
      }
      budget.nodes++;
      if (visit) out.push(visit(bm));
      else walkChildren(doc, bm, depth + 1, budget, null);
      bm = m.FPDFBookmark_GetNextSibling(doc.handle, bm);
    }
  return out;
}

function readNode(doc: PdfDocument, bm: number, depth: number, budget: OutlineBudget): Bookmark {
  const m = doc.m;
  const title = readUtf16(m, (buf, len) => m.FPDFBookmark_GetTitle(bm, buf, len));
  let target: Target = { pageIndex: null };
  const dest = m.FPDFBookmark_GetDest(doc.handle, bm);
  if (dest) target = readDest(doc, dest);
  else {
    const action = m.FPDFBookmark_GetAction(bm);
    if (action) target = readAction(doc, action);
  }
  const children = walkChildren(doc, bm, depth + 1, budget, (kid) =>
    readNode(doc, kid, depth + 1, budget),
  );
  return { title, ...target, children };
}

/** The outline, at most `MAX_OUTLINE_NODES` bookmarks and `MAX_OUTLINE_DEPTH` levels. */
export function readBookmarks(doc: PdfDocument): Bookmark[] {
  const budget = { nodes: 0, complete: true };
  return walkChildren(doc, 0, 0, budget, (bm) => readNode(doc, bm, 0, budget));
}

/** Whether the whole outline is within the read limits, so a rewrite from a read loses nothing. */
function outlineFits(doc: PdfDocument): boolean {
  const budget = { nodes: 0, complete: true };
  walkChildren(doc, 0, 0, budget, null);
  return budget.complete;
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

/** Whether `list` is within the read limits, so the outline it writes reads back whole. */
function listFits(list: readonly Bookmark[]): boolean {
  let nodes = 0;
  const stack = list.map((node) => ({ node, depth: 0 }));
  while (stack.length) {
    const { node, depth } = stack.pop()!;
    if (++nodes > MAX_OUTLINE_NODES || depth >= MAX_OUTLINE_DEPTH) return false;
    for (const child of node.children) stack.push({ node: child, depth: depth + 1 });
  }
  return true;
}

/**
 * Replace the whole outline. Refused, with the outline left as it is, while the outline is
 * past the read limits or when `list` would be: an outline is only written when it reads back
 * whole.
 */
export function writeBookmarks(doc: PdfDocument, list: Bookmark[]): void {
  if (!outlineFits(doc))
    throw new PdfError('OUTLINE_LIMIT', 'the outline is past the read limits and is kept as it is');
  if (!listFits(list))
    throw new PdfError('OUTLINE_LIMIT', 'the new outline would be past the read limits');
  if (!doc.m.EPDFBookmark_Clear(doc.handle))
    throw new PdfError('INTERNAL', 'EPDFBookmark_Clear failed');
  for (const node of list) writeNode(doc, 0, node);
}
