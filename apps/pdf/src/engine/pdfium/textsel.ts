// SPDX-License-Identifier: Apache-2.0
/** Text selection geometry, copy and search on a page. */
import type { PdfDocument } from './document';
import type { Rect } from './links';
import { readF64, withAlloc, withUtf16 } from './memory';
import { withTextPage } from './text';
import { yieldToMain } from '@gladoffice/platform/yield-to-main';

const FIND_MATCH_CASE = 1;
const FIND_WHOLE_WORD = 2;

/** Character index under a page-space point, or -1. */
export function charIndexAt(
  doc: PdfDocument,
  pageIndex: number,
  x: number,
  y: number,
  tolerance = 4,
): number {
  return withTextPage(doc, pageIndex, (tp) => {
    const i = doc.m.FPDFText_GetCharIndexAtPos(tp, x, y, tolerance, tolerance);
    return i < 0 ? -1 : i;
  });
}

export function charCount(doc: PdfDocument, pageIndex: number): number {
  return withTextPage(doc, pageIndex, (tp) => doc.m.FPDFText_CountChars(tp));
}

/** Rectangles (page space) covering characters [start, start + count). */
export function selectionRects(
  doc: PdfDocument,
  pageIndex: number,
  start: number,
  count: number,
): Rect[] {
  if (count <= 0) return [];
  return withTextPage(doc, pageIndex, (tp) => textPageRects(doc, tp, start, count));
}

/** `selectionRects` on a text page already loaded. */
function textPageRects(doc: PdfDocument, tp: number, start: number, count: number): Rect[] {
  const m = doc.m;
  const n = m.FPDFText_CountRects(tp, start, count);
  const out: Rect[] = [];
  withAlloc(m, 32, (p) => {
    for (let i = 0; i < n; i++) {
      if (!m.FPDFText_GetRect(tp, i, p, p + 8, p + 16, p + 24)) continue;
      const left = readF64(m, p);
      const top = readF64(m, p + 8);
      const right = readF64(m, p + 16);
      const bottom = readF64(m, p + 24);
      out.push({
        left: Math.min(left, right),
        bottom: Math.min(top, bottom),
        right: Math.max(left, right),
        top: Math.max(top, bottom),
      });
    }
  });
  return out;
}

export function textRange(
  doc: PdfDocument,
  pageIndex: number,
  start: number,
  count: number,
): string {
  if (count <= 0) return '';
  const m = doc.m;
  return withTextPage(doc, pageIndex, (tp) =>
    withAlloc(m, (count + 1) * 2, (buf) => {
      const written = m.FPDFText_GetText(tp, start, count, buf);
      const bytes = new Uint8Array(
        (m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory.buffer,
        buf,
        Math.max(0, written - 1) * 2,
      );
      return new TextDecoder('utf-16le').decode(bytes);
    }),
  );
}

function isWordChar(cp: number): boolean {
  return cp > 32 && !/[\s.,;:!?()[\]{}"'«»<>/\\|]/.test(String.fromCodePoint(cp));
}

/** The word containing character `index` as [start, count]. */
export function wordAt(doc: PdfDocument, pageIndex: number, index: number): [number, number] {
  const m = doc.m;
  return withTextPage(doc, pageIndex, (tp) => {
    const n = m.FPDFText_CountChars(tp);
    if (index < 0 || index >= n) return [index, 0];
    let a = index;
    let b = index;
    while (a > 0 && isWordChar(m.FPDFText_GetUnicode(tp, a - 1))) a--;
    while (b < n - 1 && isWordChar(m.FPDFText_GetUnicode(tp, b + 1))) b++;
    if (!isWordChar(m.FPDFText_GetUnicode(tp, index))) return [index, 1];
    return [a, b - a + 1];
  });
}

export interface SearchHit {
  pageIndex: number;
  start: number;
  count: number;
  rects: Rect[];
}

export function searchPage(
  doc: PdfDocument,
  pageIndex: number,
  query: string,
  opts: { matchCase?: boolean; wholeWord?: boolean } = {},
): SearchHit[] {
  if (!query) return [];
  const m = doc.m;
  const flags = (opts.matchCase ? FIND_MATCH_CASE : 0) | (opts.wholeWord ? FIND_WHOLE_WORD : 0);
  // one text page for the search and every hit's rectangles: loading it is the cost
  return withTextPage(doc, pageIndex, (tp) =>
    withUtf16(m, query, (q) => {
      const handle = m.FPDFText_FindStart(tp, q, flags, 0);
      if (!handle) return [];
      const out: SearchHit[] = [];
      try {
        let guard = 0;
        while (m.FPDFText_FindNext(handle) && guard++ < 100000) {
          const start = m.FPDFText_GetSchResultIndex(handle);
          const count = m.FPDFText_GetSchCount(handle);
          if (opts.wholeWord) {
            // Thai and its neighbours put no space between words, so a mark tells no edge there
            const mark = (i: number) =>
              /(?![\p{sc=Thai}\p{sc=Laoo}\p{sc=Khmr}\p{sc=Mymr}])\p{M}/u.test(
                String.fromCodePoint(m.FPDFText_GetUnicode(tp, i)),
              );
            if (
              (start > 0 && mark(start - 1)) ||
              (start + count < m.FPDFText_CountChars(tp) && mark(start + count))
            )
              continue;
          }
          out.push({
            pageIndex,
            start,
            count,
            rects: count > 0 ? textPageRects(doc, tp, start, count) : [],
          });
        }
      } finally {
        m.FPDFText_FindClose(handle);
      }
      return out;
    }),
  );
}

interface DocumentSearch {
  /** Stops the search before its next page; the result is then null. */
  signal?: AbortSignal;
  /** All hits found so far, after each page that had some. */
  onHits?: (hits: SearchHit[]) => void;
  /** Searches one page; default `searchPage` on this thread. */
  page?: (index: number) => SearchHit[] | Promise<SearchHit[]>;
}

/**
 * Every hit in the document, one page at a time, giving the thread back between pages
 * (docs/spec/editors/pdf.md, Search keeps the window responsive). Null once aborted.
 */
export async function searchDocument(
  doc: PdfDocument,
  query: string,
  opts: { matchCase?: boolean; wholeWord?: boolean } = {},
  run: DocumentSearch = {},
): Promise<SearchHit[] | null> {
  const out: SearchHit[] = [];
  const pages = doc.pageCount;
  for (let i = 0; i < pages; i++) {
    if (run.signal?.aborted) return null;
    const hits = run.page ? await run.page(i) : searchPage(doc, i, query, opts);
    if (run.signal?.aborted) return null;
    for (const hit of hits) out.push(hit);
    if (hits.length) run.onHits?.(out);
    await yieldToMain();
  }
  return out;
}
