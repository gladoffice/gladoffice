// SPDX-License-Identifier: Apache-2.0
import type { WrappedPdfiumModule } from '@embedpdf/pdfium';
import { readF32, readF64, withAlloc, writeF32 } from '@/engine/pdfium/memory';
import type { EditorDocument } from '@/engine/text/model/EditorDocument';
import type { Page } from '@/engine/text/model/Page';
import { removeOriginal } from './partialEdit';

/** A letter or space a page draws: its object, its place and the middle of the room it takes. */
export interface Letter {
  text: string;
  ptr: number;
  x: number;
  y: number;
  middle: number;
}

const TOLERANCE_PT = 0.05;
const FAR_PT = 20000;

export function lettersOf(m: WrappedPdfiumModule, pagePtr: number): Letter[] {
  const textPage = m.FPDFText_LoadPage(pagePtr);
  try {
    return withAlloc(m, 32, (p) =>
      Array.from({ length: m.FPDFText_CountChars(textPage) }, (_, i) => {
        m.FPDFText_GetCharOrigin(textPage, i, p, p + 8);
        m.FPDFText_GetLooseCharBox(textPage, i, p + 16);
        return {
          text: String.fromCodePoint(m.FPDFText_GetUnicode(textPage, i)),
          ptr:
            m.FPDFText_IsGenerated(textPage, i) === 1 ? 0 : m.FPDFText_GetTextObject(textPage, i),
          x: readF64(m, p),
          y: readF64(m, p + 8),
          middle: (readF32(m, p + 16) + readF32(m, p + 24)) / 2,
        };
      }).filter(({ ptr }) => ptr),
    );
  } finally {
    m.FPDFText_ClosePage(textPage);
  }
}

/** `text` without spaces and control characters. */
export const inkOf = (text: string): string =>
  text
    // a hyphen at a line end, which PDFium reads as "-" elsewhere
    .replaceAll('\u0002', '-')
    .replace(/[\u00ad\ufffe]/g, '-')
    .replace(/[\s\p{C}]+/gu, '');

const objectsOf = (m: WrappedPdfiumModule, pagePtr: number): number[] =>
  Array.from({ length: m.FPDFPage_CountObjects(pagePtr) }, (_, i) =>
    m.FPDFPage_GetObject(pagePtr, i),
  );

/**
 * Cut a text object of the page in two, between the letters of `head` and those of `tail`. The halves
 * keep the codes, kerning, font and colour, as nothing is typed again: PDFium gives a copy of the
 * object when the page is loaded once more, and its redaction takes the letters of the other half
 * out of the copy. When the halves have not exactly the letters of the object at the places they had,
 * nothing changes and the result is null.
 */
export function splitObject(
  doc: EditorDocument,
  page: Page,
  ptr: number,
  head: string,
  tail: string,
): [number, number] | null {
  const m = doc.module;
  page.markNeedsGenerate();
  page.flushGenerate(m);
  const objects = objectsOf(m, page.pagePtr);
  const at = objects.indexOf(ptr);
  const copies = [0, 1].map(() => m.FPDF_LoadPage(doc.docPtr, page.index));
  const clones: number[] = [];
  try {
    const lists = copies.map((copy) => objectsOf(m, copy));
    if (at < 0 || lists.some((list) => list.length !== objects.length)) return null;
    const all = lettersOf(m, copies[0]!).filter((letter) => letter.ptr === lists[0]![at]);
    const ink = all.filter(({ text }) => inkOf(text));
    const textOf = (part: Letter[]) => inkOf(part.map(({ text }) => text).join(''));
    const n = ink.findIndex((_, k) => k > 0 && textOf(ink.slice(0, k)) === inkOf(head));
    if (n < 0 || textOf(ink.slice(n)) !== inkOf(tail)) return null;
    if (ink.some(({ y }) => Math.abs(y - ink[0]!.y) > TOLERANCE_PT)) return null;
    const next = ink[n]!.middle;
    // a space at the cut stays in the head
    const prev = all[all.indexOf(ink[n]!) - 1]!.middle;
    const exact = [ink.slice(0, n), ink.slice(n)].map((want, k) => {
      const copy = copies[k]!;
      const clone = lists[k]![at]!;
      for (const other of lists[k]!)
        if (other !== clone && m.FPDFPage_RemoveObject(copy, other)) m.FPDFPageObj_Destroy(other);
      withAlloc(m, 16, (p) => {
        const right = (k === 0) === next > prev;
        const edge = k === 0 ? next : prev;
        const box = [right ? edge : -FAR_PT, FAR_PT, right ? FAR_PT : edge, -FAR_PT];
        box.forEach((v, i) => writeF32(m, p + i * 4, v));
        m.EPDFText_RedactInRect(copy, p, false, false);
      });
      const got = lettersOf(m, copy).filter(({ text }) => inkOf(text));
      // an object without a letter is gone
      if (m.FPDFPage_RemoveObject(copy, clone)) clones.push(clone);
      return (
        textOf(got) === textOf(want) &&
        got.length === want.length &&
        got.every(({ x, y }, i) => Math.hypot(x - want[i]!.x, y - want[i]!.y) < TOLERANCE_PT)
      );
    });
    if (clones.length < 2 || exact.includes(false)) return null;
    removeOriginal(m, page.pagePtr, ptr);
    const halves = clones.splice(0) as [number, number];
    halves.forEach((half, k) => m.FPDFPage_InsertObjectAtIndex(page.pagePtr, half, at + k));
    return halves;
  } finally {
    for (const clone of clones) m.FPDFPageObj_Destroy(clone);
    for (const copy of copies) m.FPDF_ClosePage(copy);
    page.markNeedsGenerate();
  }
}
