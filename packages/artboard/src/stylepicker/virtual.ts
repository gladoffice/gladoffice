// SPDX-License-Identifier: Apache-2.0
// The picker's card grid keeps only the rows near the viewport in the DOM (docs/spec/
// editors.md, Style panel and picker): a thousand styles would otherwise be a thousand
// cards with pictures. Rows have one height, so the visible range is arithmetic.

export interface GridLayout {
  columns: number
  /** a card's width in px */
  cardWidth: number
  /** a row's height in px, gap included */
  rowHeight: number
  rows: number
}

/**
 * Columns that fit `width` with cards at least `minCard` wide and `gap` between them;
 * `cardHeight(cardWidth)` gives a card's height.
 */
export function gridLayout(
  width: number,
  count: number,
  { minCard, gap, cardHeight }: { minCard: number; gap: number; cardHeight: (w: number) => number },
): GridLayout {
  const columns = Math.max(1, Math.floor((width + gap) / (minCard + gap)))
  const cardWidth = Math.max(1, (width - gap * (columns - 1)) / columns)
  return {
    columns,
    cardWidth,
    rowHeight: Math.ceil(cardHeight(cardWidth)) + gap,
    rows: Math.ceil(count / columns),
  }
}

/** the rows [start, end) to render: those in the viewport and `overscan` rows each side */
export function visibleRows(
  scrollTop: number,
  viewport: number,
  rowHeight: number,
  rows: number,
  overscan = 2,
): { start: number; end: number } {
  if (rows <= 0 || rowHeight <= 0) return { start: 0, end: 0 }
  const first = Math.floor(Math.max(0, scrollTop) / rowHeight)
  const last = Math.ceil((Math.max(0, scrollTop) + Math.max(0, viewport)) / rowHeight)
  return {
    start: Math.max(0, Math.min(rows, first - overscan)),
    end: Math.max(0, Math.min(rows, last + overscan)),
  }
}
