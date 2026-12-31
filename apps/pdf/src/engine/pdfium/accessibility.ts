// SPDX-License-Identifier: Apache-2.0
/** What a PDF lacks for a screen reader or the keyboard (docs/spec/document-accessibility.md, Part C). */
import { resolveValue, resourcesOf, type Value } from '../pdfdoc/compact';
import { pageObject } from '../pdfdoc/page-labels';
import { at, lacksTabOrder, readFigures, widgetsOf, type Figure } from '../pdfdoc/structure';
import { isText, readText } from '../pdfdoc/stringSecurity';
import { unionRect } from './annot-geometry';
import type { PdfDocument } from './document';
import { readPdfInfo } from './info';
import type { Rect } from './links';
import { readF32, withAlloc } from './memory';
import { isScanned } from './page-content';
import { objectsOf } from './text';

export interface PdfFigure {
  /** the object number of its structure element, which stays the same in every save */
  id: number;
  page: number;
  /** PDF points; none when its contents are not drawn by the page itself */
  rect?: Rect;
  /** it can be marked as a decoration: it holds nothing that is tagged by itself */
  decorative: boolean;
}

export interface PdfAccessibility {
  tagged: boolean;
  title: boolean;
  language: boolean;
  /** one-based pages that are a picture without text and without a description */
  pagesWithoutText: number[];
  /** each field once, on its first page (one-based) */
  fieldsWithoutTooltip: { page: number; name: string }[];
  /** one-based pages with fields that name no Tab order */
  pagesWithoutTabOrder: number[];
  /** in reading order */
  figuresWithoutAlt: PdfFigure[];
}

/** The structure and the fields are read from the written file, which the reading does not change. */
export function readAccessibility(doc: PdfDocument): PdfAccessibility {
  const info = readPdfInfo(doc);
  const out: PdfAccessibility = {
    tagged: doc.m.FPDFCatalog_IsTagged(doc.handle),
    title: !!info.title,
    language: !!info.language?.length,
    pagesWithoutText: [],
    fieldsWithoutTooltip: [],
    pagesWithoutTabOrder: [],
    figuresWithoutAlt: [],
  };
  const pdf = doc.readForCopy();
  const text = (value: Value | undefined) => (value && isText(value) ? readText(value) : '');
  const figures = readFigures(pdf);
  const described = new Set(figures.filter((figure) => figure.described).map(({ page }) => page));
  const bare = figures.filter((figure) => !figure.described);
  const places = new Map<number, Rect>();
  const numbers = new Map<number, number>();
  const named = new Set<string>();
  for (let index = 0; index < doc.pageCount; index++) {
    const num = pageObject(doc, index);
    numbers.set(num, index + 1);
    const loaded = doc.hasLoadedPage(index);
    const page = pdf.object(num).value;
    // a page that names no picture is not loaded: a long document would hold up the drawing
    const pictures = at(pdf, resolveValue(pdf, resourcesOf(pdf, page)), 'XObject');
    const mayScan = !described.has(num) && pictures?.kind === 'dict' && pictures.pairs.length > 0;
    if (mayScan && isScanned(doc, index)) out.pagesWithoutText.push(index + 1);
    const here = bare.filter((figure) => figure.page === num);
    if (here.length) placeFigures(doc, index, here, places);
    if (!loaded) doc.releasePage(index);

    if (lacksTabOrder(pdf, page)) out.pagesWithoutTabOrder.push(index + 1);
    for (const widget of widgetsOf(pdf, page)) {
      // a field's name is its own and those above it; its tooltip stands where its own name does
      const parts: string[] = [];
      let tooltip = '';
      const seen = new Set<Value>();
      for (let node: Value | undefined = widget; node && !seen.has(node);) {
        seen.add(node);
        if (!parts.length) tooltip ||= text(at(pdf, node, 'TU')).trim();
        const part = text(at(pdf, node, 'T'));
        if (part) parts.unshift(part);
        node = at(pdf, node, 'Parent');
      }
      const name = parts.join('.');
      if (tooltip || named.has(name)) continue;
      named.add(name);
      out.fieldsWithoutTooltip.push({ page: index + 1, name });
    }
  }
  out.figuresWithoutAlt = bare.flatMap(({ num, page, plain }) => {
    const [rect, onPage] = [places.get(num), numbers.get(page)];
    return onPage ? [{ id: num, page: onPage, ...(rect && { rect }), decorative: plain }] : [];
  });
  return out;
}

/** Where the page draws the marked contents of its `figures`, into `places` by figure. */
function placeFigures(
  doc: PdfDocument,
  index: number,
  figures: Figure[],
  places: Map<number, Rect>,
): void {
  const { m } = doc;
  const drawn = new Map<number, Rect[]>();
  withAlloc(m, 16, (p) => {
    for (const object of objectsOf(doc, doc.page(index))) {
      const id = m.FPDFPageObj_GetMarkedContentID(object);
      if (id < 0 || !m.FPDFPageObj_GetBounds(object, p, p + 4, p + 8, p + 12)) continue;
      const [left, bottom, right, top] = [0, 4, 8, 12].map(
        (from) => Math.round(readF32(m, p + from) * 100) / 100,
      ) as [number, number, number, number];
      if (!drawn.has(id)) drawn.set(id, []);
      drawn.get(id)!.push({ left, bottom, right, top });
    }
  });
  for (const { num, page, marks } of figures) {
    const rects = marks.flatMap((mark) => (mark.page === page && drawn.get(mark.id)) || []);
    if (rects.length) places.set(num, unionRect(rects));
  }
}
