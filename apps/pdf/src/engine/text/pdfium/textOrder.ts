// SPDX-License-Identifier: Apache-2.0
import type { EditorDocument } from '../model/EditorDocument';
import type { Page } from '../model/Page';
import { collectMemberPtrs } from '../commands/editTextHelpers';
import { readF32, withAlloc } from '../../pdfium/memory';

interface PageOrder {
  page: Page;
  objects: number[];
  runs: Map<string, number[]>;
}

/** Remember source slots before an edit emits replacement objects at the page end. */
export function captureTextOrder(doc: EditorDocument): PageOrder[] {
  const m = doc.module;
  if (!m || typeof m.FPDFPage_InsertObjectAtIndex !== 'function') return [];
  return [...doc.loadedPages()].map((page) => {
    const objects = Array.from({ length: m.FPDFPage_CountObjects(page.pagePtr) }, (_, i) =>
      m.FPDFPage_GetObject(page.pagePtr, i),
    );
    const topLevel = new Set(objects);
    return {
      page,
      objects,
      runs: new Map(
        page.runs.map((run) => [run.id, collectMemberPtrs(run).filter((p) => topLevel.has(p))]),
      ),
    };
  });
}

/** Put new letters beside the surviving letters they precede/follow in the run.
 * Unchanged objects retain their relative paint order, including paths/images.
 */
export function restoreTextOrder(doc: EditorDocument, snapshots: PageOrder[]): void {
  const m = doc.module;
  for (const { page, objects, runs } of snapshots) {
    const actual = Array.from({ length: m.FPDFPage_CountObjects(page.pagePtr) }, (_, i) =>
      m.FPDFPage_GetObject(page.pagePtr, i),
    );
    const current = new Set(actual);
    // an object that was on the page keeps its slot, also when a merge gave it to another run
    const before = new Set(objects);
    const desired = [...actual];
    const moved = new Set<number>();
    for (const run of page.runs) {
      // Cover rectangles intentionally paint over the old text, followed by
      // replacement text; moving that text underneath the cover would hide it.
      if (run.coverRectPtr) continue;
      const previous = runs.get(run.id);
      if (!previous?.length) {
        // A newly inserted line has no source slot. Find its visual successor,
        // but preserve its foreground paint order if any crossed object overlaps.
        const members = [...new Set(collectMemberPtrs(run))].filter((p) => current.has(p));
        if (!members.some((p) => !before.has(p)) || run.containerPtr) continue;
        const bounds = (ptr: number) =>
          withAlloc(m, 16, (p) => {
            if (!m.FPDFPageObj_GetBounds(ptr, p, p + 4, p + 8, p + 12)) return null;
            return {
              left: readF32(m, p),
              bottom: readF32(m, p + 4),
              right: readF32(m, p + 8),
              top: readF32(m, p + 12),
            };
          });
        const boxes = members.map(bounds).filter((b) => b !== null);
        if (!boxes.length) continue;
        const box = {
          left: Math.min(...boxes.map((b) => b.left)),
          right: Math.max(...boxes.map((b) => b.right)),
          bottom: Math.min(...boxes.map((b) => b.bottom)),
          top: Math.max(...boxes.map((b) => b.top)),
        };
        const visual = (b: typeof box) => {
          switch (page.display.rotate) {
            case 1:
              return { x: b.bottom, y: b.left, height: b.right - b.left };
            case 2:
              return { x: -b.right, y: b.bottom, height: b.top - b.bottom };
            case 3:
              return { x: -b.top, y: -b.right, height: b.right - b.left };
            default:
              return { x: b.left, y: -b.top, height: b.top - b.bottom };
          }
        };
        const position = visual(box);
        const candidates = objects
          .flatMap((ptr) => {
            if (!current.has(ptr) || m.FPDFPageObj_GetType(ptr) !== 1) return [];
            const b = bounds(ptr);
            if (!b) return [];
            const p = visual(b);
            const sameLine =
              Math.abs(p.y - position.y) <= Math.max(p.height, position.height) * 0.5;
            return (sameLine ? p.x > position.x : p.y > position.y) ? [{ ptr, p }] : [];
          })
          .sort((a, b) => a.p.y - b.p.y || a.p.x - b.p.x);
        const next = candidates[0]?.ptr;
        if (next === undefined) continue;
        const from = desired.indexOf(next);
        const end = Math.max(...members.map((ptr) => desired.indexOf(ptr)));
        if (
          desired.slice(from, end).some((ptr) => {
            if (members.includes(ptr)) return false;
            const b = bounds(ptr);
            return (
              !b ||
              (b.left < box.right && b.right > box.left && b.bottom < box.top && b.top > box.bottom)
            );
          })
        )
          continue;
        for (const ptr of members) desired.splice(desired.indexOf(ptr), 1);
        desired.splice(desired.indexOf(next), 0, ...members);
        for (const ptr of members) moved.add(ptr);
        continue;
      }
      const old = new Set(previous);
      const members = [...new Set(collectMemberPtrs(run))].filter((p) => current.has(p));
      const inserted = members.filter((p) => !before.has(p));
      if (!inserted.length) continue;
      for (const ptr of inserted) desired.splice(desired.indexOf(ptr), 1);
      for (let i = 0; i < members.length; i++) {
        const ptr = members[i]!;
        if (before.has(ptr)) continue;
        const next = members.slice(i + 1).find((p) => desired.includes(p));
        const prior = members
          .slice(0, i)
          .reverse()
          .find((p) => desired.includes(p));
        let index: number;
        if (next !== undefined) index = desired.indexOf(next);
        else if (prior !== undefined) index = desired.indexOf(prior) + 1;
        else {
          const slot = objects.findIndex((p) => old.has(p));
          const following = objects.slice(slot + 1).find((p) => desired.includes(p));
          const preceding = objects
            .slice(0, slot)
            .reverse()
            .find((p) => desired.includes(p));
          index =
            following !== undefined
              ? desired.indexOf(following)
              : preceding !== undefined
                ? desired.indexOf(preceding) + 1
                : 0;
        }
        desired.splice(index, 0, ptr);
        moved.add(ptr);
      }
    }
    if (!moved.size || desired.every((ptr, i) => ptr === actual[i])) continue;
    for (const ptr of moved) {
      if (!m.FPDFPage_RemoveObject(page.pagePtr, ptr))
        throw new Error('Cannot place edited text in reading order');
    }
    for (let i = 0; i < desired.length; i++) {
      const ptr = desired[i]!;
      if (moved.has(ptr) && !m.FPDFPage_InsertObjectAtIndex(page.pagePtr, ptr, i))
        throw new Error('Cannot place edited text in reading order');
    }
    page.markNeedsGenerate();
  }
}
