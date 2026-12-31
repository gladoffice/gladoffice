// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// Excel's fit-to-page scale: the printout shrinks (never grows) until it
/// fits in `fitToWidth` pages across and `fitToHeight` pages tall; 0 leaves
/// that axis unconstrained, and both 0 means 100%. Rows never split across
/// pages and the repeated header (heading strip + title rows) reappears on
/// every page, so the height axis is solved by simulating the pagination
/// rather than by plain division. A multi-area print area prints each area
/// on its own pages (Excel too), so the page budget applies per area and the
/// sheet-wide scale is the smallest one any area needs.

/// Print-space heights of one print area (each area starts a new page).
export interface PrintAreaHeights {
  /// Height repeated at the top of every page of this area.
  readonly repeatedHeightPt: number
  /// Title rows that stand among the body rows: they repeat only on a page that starts with body
  /// row `from` or a later one, as in Excel; an earlier page's head is `headPt` tall.
  readonly titlesInBody?: { readonly from: number; readonly headPt: number } | undefined
  /// Body row heights in print order.
  readonly rowHeightsPt: readonly number[]
  /// Floating charts and pictures down the body, from the first body row's top: a break
  /// moves before one it would cut (keepVisualsWhole).
  readonly visualsPt?: readonly Span[]
  /// The body rows a manual page break starts a page with. Fit to page counts none: it
  /// ignores manual breaks, as Excel does.
  readonly breaks?: ReadonlySet<number>
}

interface FitToPageInput {
  /// Paper minus the side margins / minus the top and bottom margins.
  readonly printableWidthPt: number
  readonly printableHeightPt: number
  readonly fitToWidth: number
  readonly fitToHeight: number
  /// The widest area (heading strip included).
  readonly contentWidthPt: number
  readonly widths?: readonly PrintAreaHeights[]
  readonly areas: readonly PrintAreaHeights[]
}

export const MIN_PRINT_SCALE = 0.1
export const MAX_PRINT_SCALE = 2

/// Step the height search takes; Excel's own fit results are whole percents.
const SCALE_STEP = 0.005

export function fitToPageScale(input: FitToPageInput): number {
  let scale = 1
  if (input.fitToWidth > 0 && input.contentWidthPt > 0 && input.printableWidthPt > 0) {
    scale = Math.min(scale, (input.printableWidthPt * input.fitToWidth) / input.contentWidthPt)
    while (
      scale > MIN_PRINT_SCALE &&
      input.widths?.some(
        (area) => pageStarts(area, input.printableWidthPt / scale).length > input.fitToWidth,
      )
    ) {
      scale = Math.max(MIN_PRINT_SCALE, scale - SCALE_STEP)
    }
  }
  if (input.fitToHeight > 0 && input.printableHeightPt > 0) {
    const areas = input.areas.filter(
      (area) => headHeight(area, 0) + sumHeights(area.rowHeightsPt) > 0,
    )
    // Plain division is an upper bound: pagination waste (unsplittable
    // rows, repeated headers) can only add pages, so step down from there
    // until every area's simulated page count fits its budget.
    for (const area of areas) {
      const total = headHeight(area, 0) + sumHeights(area.rowHeightsPt)
      scale = Math.min(scale, (input.printableHeightPt * input.fitToHeight) / total)
    }
    scale = Math.max(scale, MIN_PRINT_SCALE)
    const overflows = (capacityPt: number): boolean =>
      areas.some((area) => countPages([area], capacityPt) > input.fitToHeight)
    while (scale > MIN_PRINT_SCALE && overflows(input.printableHeightPt / scale)) {
      scale = Math.max(MIN_PRINT_SCALE, scale - SCALE_STEP)
    }
  }
  return Math.min(1, Math.max(MIN_PRINT_SCALE, scale))
}

/// Pages a set of areas occupies when a page holds `capacityPt` of content:
/// each area starts a new page, rows never split (a row taller than the
/// remaining space moves to the next page), and the repeated header takes
/// its share of every page.
export function countPages(areas: readonly PrintAreaHeights[], capacityPt: number): number {
  return areas.reduce((pages, area) => pages + pageStarts(area, capacityPt).length, 0)
}

/// The height of the head of a page that starts with body row `start`.
export function headHeight(area: PrintAreaHeights, start: number): number {
  const inBody = area.titlesInBody
  return inBody && start < inBody.from ? inBody.headPt : area.repeatedHeightPt
}

/// The body row each page of one area starts with (the first is always 0),
/// under the rule countPages counts by. Any unit works as long as the
/// heights and the capacity share it.
/// `keep` may move a break to an earlier row (keepVisualsWhole); the rows it moves start the next page.
export function pageStarts(
  area: PrintAreaHeights,
  capacityPt: number,
  keep = keepAreaVisuals(area, capacityPt),
): number[] {
  const starts = [0]
  let head = headHeight(area, 0)
  let used = head
  area.rowHeightsPt.forEach((row, index) => {
    if (area.breaks?.has(index)) {
      starts.push(index)
      used = head = headHeight(area, index)
    } else if (used + row > capacityPt && used > head) {
      const at = keep ? keep(index, starts.at(-1)!) : index
      starts.push(at)
      used = head = headHeight(area, at)
      for (let moved = at; moved < index; moved += 1) used += area.rowHeightsPt[moved]!
    }
    used += row
  })
  return starts
}

/// Where floating visuals sit down an area's body (`visualsPt`): their anchor row's top in
/// `rowTopPt` less `bodyTopPt`, plus their offset, in pt (px × 0.75). One on a title row
/// repeats with it and moves no break.
export function bodySpans(
  visuals: readonly { fromRow: number; offsetYPx: number; heightPx: number }[],
  rowTopPt: ReadonlyMap<number, number>,
  bodyTopPt: number,
): Span[] {
  const px = (value: number) => (Number.isFinite(value) && value > 0 ? value * 0.75 : 0)
  return visuals.flatMap((visual) => {
    const top = (rowTopPt.get(visual.fromRow) ?? -1) - bodyTopPt
    const start = top + px(visual.offsetYPx)
    return top < 0 ? [] : [{ start, end: start + px(visual.heightPx) }]
  })
}

/// The same across an area's columns, whose left edges `leftPt` gives.
export const acrossSpans = (
  visuals: readonly { fromColumn: number; offsetXPx: number; widthPx: number }[],
  leftPt: (column: number) => number,
  bodyLeftPt: number,
): Span[] =>
  bodySpans(
    visuals.map((v) => ({ fromRow: v.fromColumn, offsetYPx: v.offsetXPx, heightPx: v.widthPx })),
    new Map(visuals.map((v) => [v.fromColumn, leftPt(v.fromColumn)])),
    bodyLeftPt,
  )

/// The break rule of an area's own visuals, the one print-pages.ts applies to the laid-out page.
function keepAreaVisuals(
  area: PrintAreaHeights,
  capacityPt: number,
): ((index: number, pageStart: number) => number) | undefined {
  const spans = area.visualsPt
  if (!spans?.length) return undefined
  const edges: number[] = []
  let top = 0
  for (const row of area.rowHeightsPt) {
    edges.push(top)
    top += row
  }
  return (index, pageStart) =>
    keepVisualsWhole(edges, index, pageStart, spans, capacityPt - area.repeatedHeightPt)
}

/// A run of a page's length (px from the area's edge): a floating chart or picture.
export interface Span {
  readonly start: number
  readonly end: number
}

/// The item a new page starts with (`at`; `edges` are the items' starts), moved back to the
/// first item of a visual the break would cut when that visual fits on a page, as long as
/// the page before keeps an item (conversions.md, Charts on the page).
export function keepVisualsWhole(
  edges: readonly number[],
  at: number,
  pageStart: number,
  spans: readonly Span[],
  capacity: number,
): number {
  const cut = edges[at]
  if (cut === undefined) return at
  let moved = at
  for (const span of spans) {
    if (!(span.start < cut - 0.5 && span.end > cut + 0.5) || span.end - span.start > capacity)
      continue
    let first = at
    while (first > pageStart && edges[first]! > span.start + 0.5) first -= 1
    if (first > pageStart) moved = Math.min(moved, first)
  }
  return moved
}

function sumHeights(heights: readonly number[]): number {
  return heights.reduce((total, height) => total + height, 0)
}
