// SPDX-License-Identifier: Apache-2.0
// Small readers and writers of XML values that the engine's files share.
import { xmlSegments } from '../generate'

/** a model number as a whole XML attribute value (0 when it is not a finite number) */
export function wholeNumber(value: unknown): number {
  const n = Math.round(Number(value))
  return Number.isFinite(n) ? n : 0
}

/** an enumerated attribute value, or the fallback when the model holds anything else */
export function oneOf<T extends string, F extends string | null>(
  value: unknown,
  allowed: readonly T[],
  fallback: F,
): T | F {
  return allowed.includes(value as T) ? (value as T) : fallback
}

/**
 * The first whole `tag` element, '' without one. A tracked change (w:pPrChange, w:rPrChange,
 * w:tcPrChange, w:tblPrChange, w:trPrChange) nests an older copy of its own parent, whose
 * closing tag must not end the outer element.
 */
export function firstElement(xml: string, tag: string): string {
  const seg = xmlSegments(xml, tag, 0, xml.length)[0]
  return seg ? xml.slice(seg.start, seg.end) : ''
}

// a block content control with nothing in it (its properties stop at their own end)
export const EMPTY_SDT =
  /<w:sdt(?:\s[^>]*)?>\s*<w:sdtPr\b(?:(?!<\/w:sdtPr>)[\s\S])*<\/w:sdtPr>\s*(?:<w:sdtEndPr\s*\/>|<w:sdtEndPr>(?:(?!<\/w:sdtEndPr>)[\s\S])*<\/w:sdtEndPr>)?\s*<w:sdtContent>\s*<\/w:sdtContent>\s*<\/w:sdt>/
