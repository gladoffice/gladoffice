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
  }
  interface Line {
    /** the source paragraph every char of the line belongs to */
    sourceParagraph?: number
  }
}

/** the source paragraph all of a line's chars share, if any */
export function sourceParagraph(chars: readonly PdfChar[]): Pick<Line, 'sourceParagraph'> {
  const first = chars[0]?.sourceParagraph
  if (first === undefined || chars.some((c) => c.sourceParagraph !== first)) return {}
  return { sourceParagraph: first }
}

/** whether the source says a paragraph ends between two lines */
export const endsSourceParagraph = (prev: Line, cur: Line): boolean =>
  prev.sourceParagraph !== undefined &&
  cur.sourceParagraph !== undefined &&
  prev.sourceParagraph !== cur.sourceParagraph
