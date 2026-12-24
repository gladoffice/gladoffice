// SPDX-License-Identifier: Apache-2.0
/**
 * Which redaction marks are applied in place (docs/spec/editors/pdf.md, What redaction and
 * Remove metadata take out): PDFium surely removes a page's own plain text and paths and
 * nothing else, so a page whose marks touch anything else becomes a picture (redact.ts).
 */
import { get, name, resolveValue, type CanonicalPdf } from '../pdfdoc/compact';
import { boundsOf } from './annots';
import type { PdfDocument } from './document';
import type { Rect } from './links';
import { readF32, withAlloc } from './memory';
import { generateContent, objectBounds } from './objects';
import { compose, IDENTITY, matrix, placed, type Matrix } from './page-images';
import {
  FPDF_PAGEOBJ_FORM,
  FPDF_PAGEOBJ_PATH,
  FPDF_PAGEOBJ_TEXT,
  readLetters,
  type Letter,
} from './text';

/** Text render modes from this one on add the text to the clip. */
const FIRST_CLIPPING_MODE = 4;
const CURVE = 1;
/** What two marks or boxes that only meet may overlap by, in points. */
const ROUNDING = 0.02;

export function intersects(a: Rect, b: Rect, by = 0): boolean {
  return (
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > by &&
    Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom) > by
  );
}

const underMark = (box: Rect, marks: Rect[]): boolean =>
  marks.some((mark) => intersects(mark, box, ROUNDING));

/** The middle fifth: low enough for a mark that is drawn close around small letters. */
const MIDDLE = { left: 0.4, bottom: 0.4, right: 0.6, top: 0.6 };

/**
 * Whether a mark is on a letter: on its ink, or for invisible text on the middle of its place, as
 * a mark on a scan reaches a little over the words around.
 */
export const letterUnder = ({ box, place, hidden }: Letter, marks: Rect[]): boolean =>
  !!box && underMark(hidden ? placed(place, MIDDLE) : box, marks);

const listOf = (count: number, at: (i: number) => number): number[] =>
  Array.from({ length: Math.max(0, count) }, (_, i) => at(i));

const objectsOf = ({ m }: PdfDocument, page: number): number[] =>
  listOf(m.FPDFPage_CountObjects(page), (i) => m.FPDFPage_GetObject(page, i));

/** Whether the object, or for a form any part of it, lies under one of the marks. */
function touches(doc: PdfDocument, object: number, marks: Rect[], outer = IDENTITY): boolean {
  const m = doc.m;
  if (m.FPDFPageObj_GetType(object) !== FPDF_PAGEOBJ_FORM) {
    const box = placed(outer, objectBounds(doc, object));
    // a line has no height; PDFium rounds to whole pixels
    return marks.some((mark) => intersects(mark, box, -1));
  }
  const inner = compose(outer, matrix(doc, object));
  const parts = listOf(m.FPDFFormObj_CountObjects(object), (i) =>
    m.FPDFFormObj_GetObject(object, i),
  );
  return parts.some((part) => touches(doc, part, marks, inner));
}

/** Whether the page draws only with plain fonts and with graphic states of plain values. */
function drawsPlainly(pdf: CanonicalPdf, page: number): boolean {
  const resources = resolveValue(pdf, get(pdf.object(page).value, 'Resources'));
  if (resources?.kind !== 'dict') return false;
  return resources.pairs.every(({ key, value }) => {
    const kind = name(key);
    if (/^(ProcSet|ColorSpace|Properties)$/.test(kind)) return true;
    const table = resolveValue(pdf, value);
    if (table?.kind !== 'dict') return false;
    return table.pairs.every((entry) => {
      const used = resolveValue(pdf, entry.value);
      if (used?.kind !== 'dict') return false;
      if (kind === 'ExtGState')
        return used.pairs.every((pair) => resolveValue(pdf, pair.value)?.kind === 'atom');
      const type = get(used, 'Subtype');
      const plain = type?.kind === 'atom' && /^\/(Type[01]|MMType1|TrueType)$/.test(type.raw);
      return kind === 'Font' && plain;
    });
  });
}

/**
 * The marked pages on which the marks touch only what can surely be removed, each with the
 * objects they do not touch. Those are switched off: PDFium neither redacts nor writes them, so
 * the written page names just what the touched objects draw with.
 */
export function removablePages(
  doc: PdfDocument,
  marks: ReadonlyMap<number, Rect[]>,
  letters: ReadonlyMap<number, Letter[]>,
): Map<number, number[]> {
  const m = doc.m;
  const off = new Map<number, number[]>();
  for (const [index, rects] of marks) {
    const objects = objectsOf(doc, doc.page(index));
    // PDFium writes a page anew without the clip that text makes
    const clips = (object: number) =>
      m.FPDFPageObj_GetType(object) === FPDF_PAGEOBJ_TEXT &&
      m.FPDFTextObj_GetTextRenderMode(object) >= FIRST_CLIPPING_MODE;
    if (objects.some(clips)) continue;
    // invisible text stands for print that something else draws
    if (letters.get(index)!.some((letter) => letter.hidden && letterUnder(letter, rects))) continue;
    const others = objects.filter((object) => !touches(doc, object, rects));
    off.set(index, others);
    switchObjects(doc, others, false);
    generateContent(doc, index);
  }
  const pdf = doc.readForCopy();
  for (const [index, others] of off) {
    if (drawsPlainly(pdf, m.EPDFDoc_GetPageObjectNumberByIndex(doc.handle, index))) continue;
    switchObjects(doc, others, true);
    off.delete(index);
  }
  return off;
}

export function switchObjects(doc: PdfDocument, objects: number[], on: boolean): void {
  for (const object of objects) doc.m.FPDFPageObj_SetIsActive(object, on);
}

/** Whether an end of a line, or the box around a curve and its handles, is under a mark. */
function runsUnder(doc: PdfDocument, segments: number[], transform: Matrix, marks: Rect[]) {
  const m = doc.m;
  const points = segments.map((segment) =>
    withAlloc(m, 8, (p) => {
      m.FPDFPathSegment_GetPoint(segment, p, p + 4);
      return { x: readF32(m, p), y: readF32(m, p + 4) };
    }),
  );
  let bends = 0;
  return segments.some((segment, i) => {
    bends = m.FPDFPathSegment_GetType(segment) === CURVE ? bends + 1 : 0;
    // a curve is three segments, from the point before them
    if (bends % 3) return false;
    const box = placed(transform, boundsOf(points.slice(bends ? i - 3 : i, i + 1)));
    return marks.some((mark) => intersects(mark, box, -ROUNDING));
  });
}

/** Whether a letter, or a part of a path or of a clipping path, is still under a mark. */
export function leftUnder(doc: PdfDocument, index: number, marks: Rect[]): boolean {
  const m = doc.m;
  const letters = readLetters(doc, index);
  if (letters.some((letter) => letter.text.trim() && letterUnder(letter, marks))) return true;
  return objectsOf(doc, doc.page(index)).some((object) => {
    if (!touches(doc, object, marks)) return false;
    const path =
      m.FPDFPageObj_GetType(object) === FPDF_PAGEOBJ_PATH ? m.FPDFPath_CountSegments(object) : 0;
    const segments = listOf(path, (i) => m.FPDFPath_GetPathSegment(object, i));
    if (runsUnder(doc, segments, matrix(doc, object), marks)) return true;
    const clip = m.FPDFPageObj_GetClipPath(object);
    return listOf(clip && m.FPDFClipPath_CountPaths(clip), (k) => k).some((k) => {
      const count = m.FPDFClipPath_CountPathSegments(clip, k);
      const edge = listOf(count, (i) => m.FPDFClipPath_GetPathSegment(clip, k, i));
      return runsUnder(doc, edge, IDENTITY, marks);
    });
  });
}
