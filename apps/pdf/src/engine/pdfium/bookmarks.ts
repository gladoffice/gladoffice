// SPDX-License-Identifier: Apache-2.0
/** Read and rewrite the document outline (bookmarks). */
import { PdfError } from '../errors';
import { readCanonicalPdf } from '../pdfdoc/compact';
import { outlineItems } from '../pdfdoc/outline';
import type { PdfDocument } from './document';
import { readF32, readI32, readUtf16, readUtf8, withAlloc, withUtf16 } from './memory';

export interface Bookmark {
  title: string;
  /** Target page (0-based) for GoTo destinations; null for URI or none. */
  pageIndex: number | null;
  /** Vertical position on the page (PDF user space, y up), when known. */
  y?: number;
  uri?: string;
  /** Another file it opens: a PDF at a page (0-based), or any file when there is no page. */
  file?: { path: string; page?: number };
  children: Bookmark[];
}

/** FPDFAction_GetType values. */
export const PDFACTION_GOTO = 1;
const PDFACTION_REMOTEGOTO = 2;
export const PDFACTION_URI = 3;
const PDFACTION_LAUNCH = 4;

type Target = Pick<Bookmark, 'pageIndex' | 'y' | 'uri' | 'file'>;

/** The page and, when the destination sets one, the vertical position, so a rewrite keeps it. */
export function readPlace(
  doc: PdfDocument,
  dest: number,
): { pageIndex: number; x?: number; y?: number } {
  const m = doc.m;
  const pageIndex = m.FPDFDest_GetDestPageIndex(doc.handle, dest);
  // hasX, hasY, hasZoom (FPDF_BOOL), then x, y, zoom (float)
  return withAlloc(m, 24, (ptr) => {
    // the number of values (unsigned long), then up to four (float)
    const view = m.FPDFDest_GetView(dest, ptr, ptr + 4);
    const value = (k: number) => Math.round(readF32(m, ptr + 4 + k * 4) * 100) / 100;
    // /FitH and /FitBH; PDFium gives 0 for a height left out (null)
    if (view === 3 || view === 7) return { pageIndex, y: value(0) || undefined };
    // /FitR
    if (view === 5) return { pageIndex, x: value(0), y: value(3) };
    const [x, y, zoom] = [ptr + 12, ptr + 16, ptr + 20];
    const known = m.FPDFDest_GetLocationInPage(dest, ptr, ptr + 4, ptr + 8, x, y, zoom);
    const at = (k: number) =>
      known && readI32(m, ptr + k * 4)
        ? Math.round(readF32(m, ptr + 12 + k * 4) * 100) / 100
        : undefined;
    return { pageIndex, x: at(0), y: at(1) };
  });
}

export function readDest(doc: PdfDocument, dest: number): Target {
  const { pageIndex, y } = readPlace(doc, dest);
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
  if (type === PDFACTION_REMOTEGOTO || type === PDFACTION_LAUNCH) {
    const file: Target['file'] = {
      path: readUtf8(m, (buf, len) => m.FPDFAction_GetFilePath(action, buf, len)),
    };
    if (type === PDFACTION_REMOTEGOTO) {
      const dest = m.FPDFAction_GetDest(doc.handle, action);
      file.page = dest ? Math.max(0, m.FPDFDest_GetDestPageIndex(doc.handle, dest)) : 0;
    }
    if (file.path) return { pageIndex: null, file };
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
  /** PDFium's handle of each bookmark read */
  handles: Map<Bookmark, number>;
}

/** Walk `parent`'s children within the budget; `visit` reads each one. */
function walkChildren<T>(
  doc: PdfDocument,
  parent: number,
  depth: number,
  budget: OutlineBudget,
  visit: (bm: number) => T,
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
      out.push(visit(bm));
      bm = m.FPDFBookmark_GetNextSibling(doc.handle, bm);
    }
  return out;
}

function readNode(doc: PdfDocument, bm: number, depth: number, budget: OutlineBudget): Bookmark {
  const m = doc.m;
  const title = readUtf16(m, (buf, len) => m.FPDFBookmark_GetTitle(bm, buf, len));
  let target: Target = { pageIndex: null };
  // the action first: PDFium gives a link to another file's page as a destination in this one
  const action = m.FPDFBookmark_GetAction(bm);
  if (action) target = readAction(doc, action);
  else {
    const dest = m.FPDFBookmark_GetDest(doc.handle, bm);
    if (dest) target = readDest(doc, dest);
  }
  const children = walkChildren(doc, bm, depth + 1, budget, (kid) =>
    readNode(doc, kid, depth + 1, budget),
  );
  const node = { title, ...target, children };
  budget.handles.set(node, bm);
  return node;
}

function readOutline(doc: PdfDocument): OutlineBudget & { list: Bookmark[] } {
  const budget: OutlineBudget = { nodes: 0, complete: true, handles: new Map() };
  const list = walkChildren(doc, 0, 0, budget, (bm) => readNode(doc, bm, 0, budget));
  return { ...budget, list };
}

/** The outline, at most `MAX_OUTLINE_NODES` bookmarks and `MAX_OUTLINE_DEPTH` levels. */
export const readBookmarks = (doc: PdfDocument): Bookmark[] => readOutline(doc).list;

/**
 * Whether every bookmark can go with the page it opens, into a file of some pages: not one that
 * opens a link or a file, nor any past the read limits.
 */
export function bookmarksFollowPages(doc: PdfDocument): boolean {
  const { list, complete } = readOutline(doc);
  const follows = (node: Bookmark): boolean =>
    !node.uri && !node.file && node.children.every(follows);
  return complete && list.every(follows);
}

/**
 * The bookmarks of `pages`, for a file that has these pages from `first` on. One whose page is
 * left out stays, without a target, over those it holds. The `whole` file also gives those of no
 * page, with a web or mail address, but never what would start a program or open another file.
 */
export function bookmarksOfPages(
  list: readonly Bookmark[],
  pages: readonly number[],
  first = 0,
  whole = false,
): Bookmark[] {
  return list.flatMap<Bookmark>(({ title, pageIndex, y, uri, children: held }) => {
    const at = pageIndex === null ? -1 : pages.indexOf(pageIndex);
    const children = bookmarksOfPages(held, pages, first, whole);
    if (at >= 0) return [{ title, pageIndex: first + at, y, children }];
    if (!children.length && !(whole && pageIndex === null)) return [];
    const web = whole && uri && /^(https?|mailto):/i.test(uri);
    return [{ title, pageIndex: null, ...(web ? { uri } : {}), children }];
  });
}

/**
 * Adds `node`, the bookmarks of `count` pages just inserted, before the first one of a later page.
 * An outline that would pass the read limits stays as it is: the pages matter more.
 */
export function addBookmark(doc: PdfDocument, node: Bookmark, count: number): void {
  const { list, complete } = readOutline(doc);
  const at = list.findIndex(({ pageIndex }) => (pageIndex ?? -1) >= node.pageIndex! + count);
  list.splice(at < 0 ? list.length : at, 0, node);
  if (complete && listFits(list)) writeBookmarks(doc, list);
}

/**
 * Every bookmark of a page that `moved` names opens the page it gives. An outline past the read
 * limits stays as it is.
 */
export function moveBookmarks(doc: PdfDocument, moved: ReadonlyMap<number, number | null>): void {
  const { list, complete } = readOutline(doc);
  if (!complete) return;
  const follow = (nodes: Bookmark[]): Bookmark[] =>
    nodes.flatMap((node) => {
      const target = moved.get(node.pageIndex!);
      const children = follow(node.children);
      if (target === null)
        return children.length ? [{ title: node.title, pageIndex: null, children }] : [];
      return [{ ...node, pageIndex: target ?? node.pageIndex, children }];
    });
  writeBookmarks(doc, follow(list));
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

function writeTarget(doc: PdfDocument, bm: number, node: Target): void {
  const m = doc.m;
  if (node.uri) {
    const action = m.EPDFAction_CreateURI(doc.handle, node.uri);
    if (action) m.EPDFBookmark_SetAction(doc.handle, bm, action);
  } else if (node.pageIndex !== null && node.pageIndex >= 0 && node.pageIndex < doc.pageCount) {
    const dest = createPageDestination(doc, node.pageIndex, node.y);
    if (dest) m.EPDFBookmark_SetDest(doc.handle, bm, dest);
  } else if (node.file) {
    const { path, page } = node.file;
    const action = withUtf16(m, path, (ptr) =>
      page === undefined
        ? m.EPDFAction_CreateLaunch(doc.handle, ptr)
        : m.EPDFAction_CreateRemoteGoToDest(
            doc.handle,
            ptr,
            m.EPDFDest_CreateRemoteXYZ(doc.handle, page, false, 0, false, 0, false, 0),
          ),
    );
    if (action) m.EPDFBookmark_SetAction(doc.handle, bm, action);
  }
}

/** `file` apart: the assistant's list has none, and leaves the bookmark's own */
const sameTarget = (a: Target, b: Target) =>
  a.pageIndex === b.pageIndex && a.y === b.y && a.uri === b.uri;
const alike = (a: Bookmark, b: Bookmark) => a.title === b.title && sameTarget(a, b);
const sameTree = (a: Bookmark, b: Bookmark): boolean =>
  alike(a, b) &&
  a.children.length === b.children.length &&
  a.children.every((child, i) => sameTree(child, b.children[i]!));

interface OutlineChange {
  added: [bm: number, node: Bookmark][];
  gone: Bookmark[];
}

/**
 * Makes `held`, the bookmarks under `parent`, into `list`, writing only what differs: a
 * bookmark holds more than `Bookmark` does (a zoom, a colour, whether it
 * is open). `handles` has PDFium's handle of each held one. What is left to do goes into
 * `change`: a bookmark that moves is among both the new and the gone.
 */
function sync(
  doc: PdfDocument,
  handles: ReadonlyMap<Bookmark, number>,
  parent: number,
  held: readonly Bookmark[],
  list: readonly Bookmark[],
  change: OutlineChange,
): void {
  const m = doc.m;
  let from = 0;
  while (from < held.length && from < list.length && sameTree(held[from]!, list[from]!)) from++;
  let end = held.length;
  let to = list.length;
  while (end > from && to > from && sameTree(held[end - 1]!, list[to - 1]!)) {
    end--;
    to--;
  }
  let prev = from ? handles.get(held[from - 1]!)! : 0;
  let next = from;
  for (const node of list.slice(from, to)) {
    let at = next;
    while (at < end && !alike(held[at]!, node)) at++;
    // none is the same: the next one was renamed or got another target, or `node` is new
    const old = held[next];
    if (at === end)
      at = next < end && (old!.title === node.title || sameTarget(old!, node)) ? next : -1;
    let bm: number;
    if (at < 0) {
      bm = withUtf16(m, node.title, (ptr) =>
        m.EPDFBookmark_InsertAfter(doc.handle, parent, prev, ptr),
      );
      if (!bm) throw new PdfError('INTERNAL', 'EPDFBookmark_InsertAfter failed');
      change.added.push([bm, node]);
      sync(doc, handles, bm, [], node.children, change);
    } else {
      while (next < at) change.gone.push(held[next++]!);
      const kept = held[next++]!;
      bm = handles.get(kept)!;
      if (kept.title !== node.title)
        withUtf16(m, node.title, (ptr) => m.EPDFBookmark_SetTitle(bm, ptr));
      if (!sameTarget(kept, node)) {
        m.EPDFBookmark_ClearTarget(bm);
        doc.movedBookmarks.delete(bm);
        writeTarget(doc, bm, node);
      }
      sync(doc, handles, bm, kept.children, node.children, change);
    }
    prev = bm;
  }
  while (next < end) change.gone.push(held[next++]!);
}

/** PDFium's handles of the bookmarks under `parent`, depth first, as a save writes them. */
function handlesUnder(doc: PdfDocument, parent = 0): number[] {
  const out: number[] = [];
  let bm = doc.m.FPDFBookmark_GetFirstChild(doc.handle, parent);
  for (; bm; bm = doc.m.FPDFBookmark_GetNextSibling(doc.handle, bm))
    out.push(bm, ...handlesUnder(doc, bm));
  return out;
}

/** The new bookmarks get their targets, and one that moved all it had; the gone go. */
function settle(
  doc: PdfDocument,
  handles: ReadonlyMap<Bookmark, number>,
  { added, gone }: OutlineChange,
): void {
  if (!added.length && !gone.length) return;
  const m = doc.m;
  const under = (b: Bookmark): Bookmark[] => [b, ...b.children.flatMap(under)];
  const left = gone.flatMap(under);
  const moved: [from: number, to: number][] = [];
  for (const [bm, node] of added) {
    // the assistant's list names no file: the bookmark keeps the one it opens
    const at = left.findIndex(
      (old) => alike(old, node) && (!node.file || old.file?.path === node.file.path),
    );
    const old = at < 0 ? undefined : left.splice(at, 1)[0]!;
    writeTarget(doc, bm, old ?? node);
    if (old) moved.push([handles.get(old)!, bm]);
  }
  if (moved.length) {
    const items = outlineItems(readCanonicalPdf(doc.save({ withoutSecurity: true, open: true })));
    const held = new Map(handlesUnder(doc).map((bm, i) => [bm, items[i]!]));
    for (const [from, to] of moved) doc.movedBookmarks.set(to, held.get(from)!);
  }
  for (const old of gone) {
    const bm = handles.get(old)!;
    // PDFium may give a dead one's handle to a new bookmark
    for (const dead of [bm, ...handlesUnder(doc, bm)]) doc.movedBookmarks.delete(dead);
    m.EPDFBookmark_Delete(doc.handle, bm);
  }
  doc.outlineStyles = () => handlesUnder(doc).map((bm) => doc.movedBookmarks.get(bm));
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
 * Make the outline into `list`; a bookmark that stays is not written. Refused, with the
 * outline left as it is, while the outline is past the read limits or when `list` would be: an
 * outline is only written when it reads back whole.
 */
export function writeBookmarks(doc: PdfDocument, list: Bookmark[]): void {
  const held = readOutline(doc);
  if (!held.complete)
    throw new PdfError('OUTLINE_LIMIT', 'the outline is past the read limits and is kept as it is');
  if (!listFits(list))
    throw new PdfError('OUTLINE_LIMIT', 'the new outline would be past the read limits');
  const change: OutlineChange = { added: [], gone: [] };
  sync(doc, held.handles, 0, held.list, list, change);
  settle(doc, held.handles, change);
}
