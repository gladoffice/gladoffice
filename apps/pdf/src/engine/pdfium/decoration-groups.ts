// SPDX-License-Identifier: Apache-2.0
import { PdfError } from '../errors';
import { DisplayTransform } from '../text/model/DisplayTransform';
import type { PdfDocument } from './document';
import { readU32, readUtf16, withAlloc } from './memory';
import { generateContent, objectBounds } from './objects';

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
const PREFIX = 'GladOfficeDecoration-v1-';
const MARK =
  /^GladOfficeDecoration-v1-(watermark|header-footer)-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function createDecorationIdentity(kind: DecorationKind): DecorationIdentity {
  return { id: crypto.randomUUID(), kind };
}
export function markDecorationObject(
  doc: PdfDocument,
  object: number,
  group: DecorationIdentity,
): void {
  if (!doc.m.FPDFPageObj_AddMark(object, `${PREFIX}${group.kind}-${group.id}`))
    throw new PdfError('INTERNAL', 'Cannot mark decoration identity');
}
export function decorationObjectIdentity(
  doc: PdfDocument,
  object: number,
): DecorationIdentity | null {
  const { m } = doc;
  for (let index = 0; index < m.FPDFPageObj_CountMarks(object); index++) {
    const mark = m.FPDFPageObj_GetMark(object, index);
    const name = withAlloc(m, 4, (length) =>
      readUtf16(m, (buffer, size) =>
        m.FPDFPageObjMark_GetName(mark, buffer, size, length) ? readU32(m, length) : 0,
      ),
    );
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
export function removeDecorationGroup(doc: PdfDocument, groupId: string): number {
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
  }
  return removed;
}

/** Persistent sibling anchors used only by exact removed-decoration restoration. */
const ANCHOR_PREFIX = 'GladOfficeDecorationAnchor-v1-';
export function decorationObjectAnchors(doc: PdfDocument, object: number): string[] {
  const { m } = doc;
  const anchors: string[] = [];
  for (let index = 0; index < m.FPDFPageObj_CountMarks(object); index++) {
    const mark = m.FPDFPageObj_GetMark(object, index);
    const name = withAlloc(m, 4, (length) =>
      readUtf16(m, (buffer, size) =>
        m.FPDFPageObjMark_GetName(mark, buffer, size, length) ? readU32(m, length) : 0,
      ),
    );
    if (name.startsWith(ANCHOR_PREFIX)) {
      const anchor = name.slice(ANCHOR_PREFIX.length);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(anchor))
        throw new PdfError('INVALID_ARGUMENT', 'Malformed decoration anchor');
      anchors.push(anchor);
    }
  }
  return anchors;
}
export function markDecorationAnchor(doc: PdfDocument, object: number): string {
  const previous = decorationObjectAnchors(doc, object);
  if (previous.length > 1) throw new PdfError('INVALID_ARGUMENT', 'Ambiguous decoration anchor');
  if (previous.length) return previous[0]!;
  const anchor = crypto.randomUUID();
  if (!doc.m.FPDFPageObj_AddMark(object, `${ANCHOR_PREFIX}${anchor}`))
    throw new PdfError('INTERNAL', 'Cannot mark decoration anchor');
  return anchor;
}
