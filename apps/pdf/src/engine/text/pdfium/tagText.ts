// SPDX-License-Identifier: Apache-2.0
/**
 * Numbers the text that edits drew in a tagged PDF, for its tags (docs/spec/document-accessibility.md,
 * Part C). It is done as the document is read for a save, so moves, undo and deletions need no
 * bookkeeping; `pdfdoc/text-tags.ts` writes the elements.
 */
import type { TextTags } from '@/engine/pdfdoc/text-tags';
import { withAlloc } from '@/engine/pdfium/memory';
import { countSignatures } from '@/engine/pdfium/signatures';
import type { EditorDocument } from '@/engine/text/model/EditorDocument';
import type { Page } from '@/engine/text/model/Page';
import { isRightToLeft, readingLines } from '@/engine/text/pdfium/textOrder';
import type { ExtendedPdfiumRuntime } from '@/engine/text/pdfiumShim';

interface Box {
  left: number;
  bottom: number;
  right: number;
  top: number;
}

/** A signed file grows by a revision, which keeps the structure it has. */
const canTag = ({ module: m, docPtr, hostDocument }: EditorDocument) =>
  !!hostDocument && m.FPDFCatalog_IsTagged(docPtr) && !countSignatures(hostDocument);

/** Numbers the new text of every page and says where its tags belong. */
export function tagText(doc: EditorDocument): TextTags[] {
  if (!canTag(doc)) return [];
  return doc
    .loadedPages()
    .filter((page) => page.regenerated || page.needsGenerateContent)
    .flatMap((page) => tagPage(doc, page) ?? []);
}

/** The page's part of it; before the page's runs are read again, which lose what is new. */
export function tagPage(doc: EditorDocument, page: Page): TextTags | null {
  if (!canTag(doc)) return null;
  const m = doc.module;
  const objects = new Set(
    Array.from({ length: m.FPDFPage_CountObjects(page.pagePtr) }, (_, i) =>
      m.FPDFPage_GetObject(page.pagePtr, i),
    ),
  );
  const idOf = (ptr: number) => m.FPDFPageObj_GetMarkedContentID(ptr);
  const own = (page.textTags ??= { next: 0, belongsTo: new Map() });
  /** The number that the file had for this text, or the first of a new one. */
  const originOf = (id: number) => own.belongsTo.get(id) ?? id;
  const joined = new Map<number, number[]>();
  const added = new Map<number, number[]>();
  const mirrored = new Set<number>();
  for (const run of page.runs) {
    const isMirrored = isRightToLeft(run.text);
    let origin = typeof run.tag === 'number' ? originOf(run.tag) : run.tag;
    // a run can hold several elements, as the items of a list; each line begins in its own
    for (const line of readingLines(run)) {
      const ptrs = line.ptrs.filter((ptr) => objects.has(ptr));
      const first = ptrs.map(idOf).find((id) => id >= 0) ?? line.tag;
      if (typeof first === 'number') origin = originOf(first);
      for (const ptr of ptrs) {
        let id = idOf(ptr);
        const drawnFor = run.leafTags?.get(ptr);
        if (id >= 0) origin = originOf(id);
        // marked without a number: an artifact
        else if (m.FPDFPageObj_CountMarks(ptr) > 0) continue;
        else if (typeof drawnFor === 'number') origin = originOf(drawnFor);
        if (origin === undefined) continue;
        if (id < 0) {
          own.next ||= highestId(doc, page, objects) + 1;
          id = own.next++;
          if (origin === 'new') origin = id;
          m.FPDFPageObjMark_SetIntParam(
            doc.docPtr,
            ptr,
            m.FPDFPageObj_AddMark(ptr, 'P'),
            'MCID',
            id,
          );
          own.belongsTo.set(id, origin);
          page.markNeedsGenerate();
        }
        const to = origin as number;
        const texts = own.belongsTo.has(to) ? added : joined;
        const ids = texts.get(to) ?? [];
        texts.set(to, ids);
        // the objects of one marked content follow each other
        if (ids.at(-1) !== id) ids.push(id);
        if (isMirrored) mirrored.add(to);
      }
    }
  }
  for (const [to, ids] of joined) if (ids.every((id) => id === to)) joined.delete(to);
  if (!joined.size && !added.size) return null;
  return {
    page: m.EPDFDoc_GetPageObjectNumberByIndex(doc.docPtr, page.index),
    next: own.next,
    joined: [...joined].map(([to, ids]) => ({ to, ids })),
    added: placed(doc, page, objects, added, mirrored),
  };
}

/** The highest number in use on the page, or named by the structure for what was deleted. */
function highestId({ module: m }: EditorDocument, page: Page, objects: Iterable<number>): number {
  let highest = -1;
  for (const ptr of objects) highest = Math.max(highest, m.FPDFPageObj_GetMarkedContentID(ptr));
  const tree = m.FPDF_StructTree_GetForPage(page.pagePtr);
  if (!tree) return highest;
  const todo = Array.from({ length: m.FPDF_StructTree_CountChildren(tree) }, (_, i) =>
    m.FPDF_StructTree_GetChildAtIndex(tree, i),
  );
  const seen = new Set<number>();
  for (let element = todo.pop(); element !== undefined; element = todo.pop()) {
    if (!element || seen.has(element)) continue;
    seen.add(element);
    for (let i = m.FPDF_StructElement_CountChildren(element) - 1; i >= 0; i--) {
      highest = Math.max(highest, m.FPDF_StructElement_GetChildMarkedContentID(element, i));
      todo.push(m.FPDF_StructElement_GetChildAtIndex(element, i));
    }
  }
  m.FPDF_StructTree_Close(tree);
  return highest;
}

/** Each new text with the tagged content it is read after or before. */
function placed(
  { module: m }: EditorDocument,
  page: Page,
  objects: Iterable<number>,
  added: ReadonlyMap<number, number[]>,
  mirrored: ReadonlySet<number>,
): TextTags['added'] {
  const boxes = new Map<number, Box[]>();
  for (const ptr of added.size ? objects : []) {
    const id = m.FPDFPageObj_GetMarkedContentID(ptr);
    const box = id >= 0 && boxOf(m, page, ptr);
    if (box) boxes.set(id, [...(boxes.get(id) ?? []), box]);
  }
  const texts = [...added].map(([to, ids]) => {
    const parts = ids.flatMap((id) => boxes.get(id) ?? []);
    for (const id of ids) boxes.delete(id);
    const box: Box = {
      left: Math.min(...parts.map((part) => part.left)),
      bottom: Math.min(...parts.map((part) => part.bottom)),
      right: Math.max(...parts.map((part) => part.right)),
      top: Math.max(...parts.map((part) => part.top)),
    };
    return { ids, box, isMirrored: mirrored.has(to) };
  });
  texts.sort(
    (a, b) => b.box.top - a.box.top || (a.box.left - b.box.left) * (a.isMirrored ? -1 : 1),
  );
  return texts.map(({ ids, box, isMirrored }) => {
    const place = isMirrored
      ? neighbour(mirror(box), new Map([...boxes].map(([id, parts]) => [id, parts.map(mirror)])))
      : neighbour(box, boxes);
    // the next new text can stand below this one
    boxes.set(ids[0]!, [box]);
    return { ids, ...place };
  });
}

const mirror = ({ left, right, ...rest }: Box): Box => ({ ...rest, left: -right, right: -left });

function boxOf(m: EditorDocument['module'], page: Page, ptr: number): Box | null {
  return withAlloc(m, 16, (p) => {
    if (!m.FPDFPageObj_GetBounds(ptr, p, p + 4, p + 8, p + 12)) return null;
    const heap = (m.pdfium as typeof m.pdfium & ExtendedPdfiumRuntime).HEAPU8;
    const [left, bottom, right, top] = new Float32Array(heap.buffer, p, 4);
    // as the page is seen, which can be turned
    const [a, b] = [page.display.apply(left!, bottom!), page.display.apply(right!, top!)];
    return {
      left: Math.min(a.x, b.x),
      bottom: Math.min(a.y, b.y),
      right: Math.max(a.x, b.x),
      top: Math.max(a.y, b.y),
    };
  });
}

/**
 * What a reader comes from: the label just left of the text (just right in
 * right-to-left text, given mirrored), else what stands above it in its
 * column; at the top of a column, what it goes on to.
 */
function neighbour(
  text: Box,
  boxes: ReadonlyMap<number, Box[]>,
): { after?: number; before?: number } {
  const middle = (text.top + text.bottom) / 2;
  const near = 3 * (text.top - text.bottom);
  let best: { rank: number; gap: number; place: { after?: number; before?: number } } | undefined;
  for (const [id, parts] of boxes)
    for (const box of parts) {
      const center = (box.top + box.bottom) / 2;
      const isLine = middle < box.top && middle > box.bottom;
      const isColumn = text.left < box.right && text.right > box.left;
      const left = text.left - box.right;
      const above = center >= middle;
      const [rank, gap] =
        isLine && !isColumn && left > -1 && left < near
          ? [0, left]
          : isColumn && above
            ? [1, Math.max(0, box.bottom - text.top)]
            : isLine
              ? [2, Math.abs(left)]
              : isColumn
                ? [3, text.bottom - box.top]
                : [above ? 4 : 5, Math.abs(center - middle)];
      if (best && (best.rank < rank || (best.rank === rank && best.gap <= gap))) continue;
      const isAfter = rank === 2 ? left > -1 : rank !== 3 && rank !== 5;
      best = { rank, gap, place: isAfter ? { after: id } : { before: id } };
    }
  return best?.place ?? {};
}
