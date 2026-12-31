// SPDX-License-Identifier: Apache-2.0
import type { Line, PdfChar } from '../ir'

declare module '../ir' {
  interface PdfChar {
    /**
     * the source document's own paragraph, from a source that knows it (the Design
     * export; PDFs never set it): lines of different source paragraphs never join one
     * paragraph
     */
    sourceParagraph?: number
    /** the first char of a list item (label-lists.ts) */
    startsItem?: true
  }
  interface Line {
    /** the source paragraph every char of the line belongs to */
    sourceParagraph?: number
    startsItem?: true
  }
}

/** the source paragraph all of a line's chars share, if any, and whether the line starts a list item */
export function sourceParagraph(
  chars: readonly PdfChar[],
): Pick<Line, 'sourceParagraph' | 'startsItem'> {
  const item = chars.some((c) => c.startsItem) ? { startsItem: true as const } : {}
  const first = chars[0]?.sourceParagraph
  if (first === undefined || chars.some((c) => c.sourceParagraph !== first)) return item
  return { ...item, sourceParagraph: first }
}

/** whether the source, or a list item, says a paragraph ends between two lines */
export const endsSourceParagraph = (prev: Line, cur: Line): boolean =>
  cur.startsItem === true ||
  (prev.sourceParagraph !== undefined &&
    cur.sourceParagraph !== undefined &&
    prev.sourceParagraph !== cur.sourceParagraph)
