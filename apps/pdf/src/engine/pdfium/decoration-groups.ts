// SPDX-License-Identifier: Apache-2.0
import { PdfError } from '../errors';
import { DisplayTransform } from '../text/model/DisplayTransform';
import { readCanonicalPdf, type CanonicalPdf } from '../pdfdoc/compact';
import { createBlankDocument } from './create';
import { PdfDocument } from './document';
import { readU32, readUtf16, withAlloc } from './memory';
import { generateContent, insertObject, objectBounds } from './objects';

export type DecorationKind = 'watermark' | 'header-footer';
export interface DecorationIdentity {
  id: string;
  kind: DecorationKind;
}
export interface DecorationGroup extends DecorationIdentity {
  pages: number[];
  objectCount: number;
}
/** Top-left display-PDF coordinates, before the host applies CSS zoom. */
export interface DecorationRegion {
  groupId: string;
  kind: DecorationKind;
  pageIndex: number;
  left: number;
  top: number;
  width: number;
  height: number;
}
export const DECORATION_MARK = 'GladOfficeDecoration-v1-';
/** The marked content that holds the marks of one page on a `MarkSheet`. */
export const PAGE_MARK = 'GladOfficePage-';
const MARK =
  /^GladOfficeDecoration-v1-(watermark|header-footer)-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function createDecorationIdentity(kind: DecorationKind): DecorationIdentity {
  return { id: crypto.randomUUID(), kind };
}
function markDecorationObject(doc: PdfDocument, object: number, group: DecorationIdentity): void {
  if (!doc.m.FPDFPageObj_AddMark(object, `${DECORATION_MARK}${group.kind}-${group.id}`))
    throw new PdfError('INTERNAL', 'Cannot mark decoration identity');
}

/** The time PDFium takes for a content grows with the square of its objects too. */
const PAGES_ON_A_SHEET = 50;

/** A small document that the marks of all pages are drawn in, those of 50 on one page (decorate.ts). */
export class MarkSheet {
  /** The pages that get marks, each with the page whose marks it gets. */
  readonly pages = new Map<number, number>();
  private readonly drawn = new Map<string, number>();
  private placed = 0;

  private constructor(readonly doc: PdfDocument) {}

  static async for(pages: number): Promise<MarkSheet> {
    const sheets = Math.max(1, Math.ceil(pages / PAGES_ON_A_SHEET));
    return new MarkSheet(await PdfDocument.open(await createBlankDocument(sheets)));
  }

  /** The page of `doc` that the next marks go on. */
  get at(): number {
    return Math.floor(this.placed / PAGES_ON_A_SHEET);
  }

  place(pageIndex: number, objects: readonly number[], group?: DecorationIdentity): void {
    for (const object of objects) {
      // the outer one, so that each page's marks stand together
      if (!this.doc.m.FPDFPageObj_AddMark(object, `${PAGE_MARK}${pageIndex}`))
        throw new PdfError('INTERNAL', 'Cannot mark the page of a decoration');
      if (group) markDecorationObject(this.doc, object, group);
      insertObject(this.doc, this.at, object);
    }
    if (objects.length) this.pages.set(pageIndex, pageIndex);
    this.placed++;
  }

  /** Whether a page of this `geometry` has its marks here, which page `pageIndex` then gets too. */
  repeats(pageIndex: number, geometry: readonly unknown[]): boolean {
    const key = JSON.stringify(geometry);
    const from = this.drawn.get(key);
    if (from === undefined) this.drawn.set(key, pageIndex);
    else this.pages.set(pageIndex, from);
    return from !== undefined;
  }

  finish(): CanonicalPdf {
    for (let page = 0; page * PAGES_ON_A_SHEET < this.placed; page++)
      generateContent(this.doc, page);
    return readCanonicalPdf(this.doc.rawSave().bytes);
  }
}

/** Where marks are drawn: on the pages themselves, or on a sheet for all of them. */
export interface MarkTarget {
  sheet?: MarkSheet;
  /** Called after every page. */
  progress?: () => void;
}

/** Puts the finished `objects` on a page, or on the sheet for it. */
export function placeMarks(
  doc: PdfDocument,
  pageIndex: number,
  objects: readonly number[],
  { sheet, progress }: MarkTarget,
  group?: DecorationIdentity,
  atBack = false,
): void {
  if (sheet) sheet.place(pageIndex, objects, group);
  else {
    objects.forEach((object, k) => {
      if (group) markDecorationObject(doc, object, group);
      insertObject(doc, pageIndex, object, atBack ? k : undefined);
    });
    if (objects.length) generateContent(doc, pageIndex);
  }
  doc.releasePage(pageIndex);
  progress?.();
}
/** The names of the marked contents a page object is in. */
export const markNames = ({ m }: PdfDocument, object: number): string[] =>
  Array.from({ length: Math.max(0, m.FPDFPageObj_CountMarks(object)) }, (_, index) => {
    const mark = m.FPDFPageObj_GetMark(object, index);
    return withAlloc(m, 4, (length) =>
      readUtf16(m, (buffer, size) =>
        m.FPDFPageObjMark_GetName(mark, buffer, size, length) ? readU32(m, length) : 0,
      ),
    );
  });

export function decorationObjectIdentity(
  doc: PdfDocument,
  object: number,
): DecorationIdentity | null {
  for (const name of markNames(doc, object)) {
    const match = MARK.exec(name);
    if (match) return { id: match[2]!, kind: match[1] as DecorationKind };
  }
  return null;
}
export function readDecorationGroups(doc: PdfDocument): DecorationGroup[] {
  const groups = new Map<string, DecorationGroup>();
  for (let pageIndex = 0; pageIndex < doc.pageCount; pageIndex++) {
    const page = doc.page(pageIndex);
    for (let index = 0; index < doc.m.FPDFPage_CountObjects(page); index++) {
      const group = decorationObjectIdentity(doc, doc.m.FPDFPage_GetObject(page, index));
      if (!group) continue;
      let found = groups.get(group.id);
      if (!found) {
        found = { ...group, pages: [], objectCount: 0 };
        groups.set(group.id, found);
      }
      if (!found.pages.includes(pageIndex)) found.pages.push(pageIndex);
      found.objectCount++;
    }
  }
  return [...groups.values()];
}
export function readPageDecorationRegions(doc: PdfDocument, pageIndex: number): DecorationRegion[] {
  const page = doc.page(pageIndex);
  const info = doc.pageInfo(pageIndex);
  const transform = DisplayTransform.fromPage(doc.m, page, info.width, info.height);
  const regions: DecorationRegion[] = [];
  for (let index = 0; index < doc.m.FPDFPage_CountObjects(page); index++) {
    const object = doc.m.FPDFPage_GetObject(page, index);
    const group = decorationObjectIdentity(doc, object);
    if (!group) continue;
    const bounds = objectBounds(doc, object);
    const corners = [
      transform.apply(bounds.left, bounds.bottom),
      transform.apply(bounds.left, bounds.top),
      transform.apply(bounds.right, bounds.bottom),
      transform.apply(bounds.right, bounds.top),
    ];
    const left = Math.max(0, Math.min(...corners.map((p) => p.x)));
    const right = Math.min(info.width, Math.max(...corners.map((p) => p.x)));
    const top = Math.max(0, info.height - Math.max(...corners.map((p) => p.y)));
    const bottom = Math.min(info.height, info.height - Math.min(...corners.map((p) => p.y)));
    if ([left, right, top, bottom].every(Number.isFinite) && right > left && bottom > top)
      regions.push({
        groupId: group.id,
        kind: group.kind,
        pageIndex,
        left,
        top,
        width: right - left,
        height: bottom - top,
      });
  }
  return regions;
}
/** Remove exact marked members only; callers provide the existing atomic history pipeline. */
export function removeDecorationGroup(
  doc: PdfDocument,
  groupId: string,
  progress?: () => void,
): number {
  let removed = 0;
  for (let pageIndex = 0; pageIndex < doc.pageCount; pageIndex++) {
    const page = doc.page(pageIndex);
    let changed = false;
    for (let index = doc.m.FPDFPage_CountObjects(page) - 1; index >= 0; index--) {
      const object = doc.m.FPDFPage_GetObject(page, index);
      if (decorationObjectIdentity(doc, object)?.id !== groupId) continue;
      if (!doc.m.FPDFPage_RemoveObject(page, object))
        throw new PdfError('INTERNAL', 'Cannot remove decoration object');
      doc.m.FPDFPageObj_Destroy(object);
      changed = true;
      removed++;
    }
    if (changed) generateContent(doc, pageIndex);
    progress?.();
  }
  return removed;
}
