// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Word column balancing of a multi-column region (computeSectionedSlicesF2's region closures).
import type { BlockBox, SliceOutputs } from '../pagination-types'

export type ColEntry = {
  y: number
  repeatHeader?: { top: number; height: number }
  /** where the endnotes begin, px down the region */
  endnotesY?: number
}
export type Region = {
  top: number
  height: number
  section: number
  cols: number
  entries: ColEntry[]
}

/** its footnotes stand below all columns, not in them */
const textEndOf = (b: BlockBox) => b.top + b.height - (b.footnoteExtraPx ?? 0)

/** Equal column widths: the cuts that fill the columns at the smallest common height. */
export function balanceEqual(
  region: Region,
  startY: number,
  endBi: number,
  endY: number,
  blocks: BlockBox[],
  regionStartBi: number,
  /** the height the footnotes leave the columns */
  limit: number,
): number | null {
  // boundary units: block tops always cuttable; in-block line starts cuttable
  // per widow/orphan atomicity. Each unit carries the counted content height of
  // its piece (0 for empty paragraph marks — they flow but don't add quota)
  type Unit = { y: number; h: number; cut: boolean }
  const units: Unit[] = []
  // trailing whitespace before the closing block (space-after / inter-section
  // spacing) must not inflate the last column's extent
  let contentEnd = startY
  for (let i = regionStartBi; i < endBi; i++) {
    const b = blocks[i]
    if (b.tableRows) return null
    if (b.floated) continue
    const end = textEndOf(b)
    if (end < startY + 0.01 || b.top > endY - 0.01) continue
    const bottom = Math.min(end, endY)
    // trailing empty paragraph marks are absorbed (they don't extend the region)
    if (!b.emptyPara) contentEnd = Math.max(contentEnd, bottom)
    const minKeep = b.widowControl !== false ? 2 : 1
    const lbs = b.lineBoxes && b.lineBoxes.length > 0 ? b.lineBoxes : null
    const n = lbs ? lbs.length : 1
    for (let k = 0; k < n; k++) {
      // a block split across the page boundary contributes only its lines within
      // the region (clip to startY); its clipped head is not a cut point
      const lineTop = (i: number) =>
        b.top + (i > 0 ? (b.spaceBeforePx ?? 0) + lbs![i].offsetInBlock : 0)
      const rawY = lineTop(k)
      if (rawY > endY - 0.01) break
      const next = lbs && k + 1 < n ? Math.min(lineTop(k + 1), bottom) : bottom
      if (next < startY + 0.01) continue
      const y = Math.max(rawY, startY)
      units.push({
        y,
        h: b.emptyPara ? 0 : Math.max(next - y, 0),
        cut: rawY >= startY - 0.01 && (k === 0 || (k >= minKeep && n - k >= minKeep)),
      })
    }
  }
  const countedH = units.reduce((s, u) => s + u.h, 0)
  if (countedH <= 0.01 || contentEnd - startY <= 0.01) return null
  // Find the smallest common height that fits all columns. Rounding each
  // column up from the average can leave the final one several lines short.
  const edges = [{ y: startY, h: 0 }]
  let acc = 0
  for (const u of units) {
    if (u.cut && u.y > startY + 0.01) edges.push({ y: u.y, h: acc })
    acc += u.h
  }
  edges.push({ y: endY, h: countedH })
  const cutsAt = (height: number): number[] | null => {
    const cuts: number[] = []
    let from = 0
    for (let c = 0; c < region.cols - 1 && from < edges.length - 1; c++) {
      let next = from
      while (next + 1 < edges.length && edges[next + 1].h - edges[from].h <= height + 0.001) next++
      if (next === from) return null
      if (next < edges.length - 1) cuts.push(edges[next].y)
      from = next
    }
    return countedH - edges[from].h <= height + 0.001 ? cuts : null
  }
  let low = countedH / region.cols
  let high = countedH
  while (high - low > 0.001) {
    const mid = (low + high) / 2
    if (cutsAt(mid)) high = mid
    else low = mid
  }
  const cuts = cutsAt(high)!
  while (cuts.length < region.cols - 1) cuts.push(endY) // trailing empty columns
  // column extents measured to the content end (trailing whitespace excluded)
  const cutEdges = [startY, ...cuts, endY].map((y) => Math.min(y, contentEnd))
  let maxExtent = 0
  for (let k = 1; k < cutEdges.length; k++)
    maxExtent = Math.max(maxExtent, cutEdges[k] - cutEdges[k - 1])
  // whole paragraphs can need more than the columns have, whose text was cut to fit
  if (maxExtent > limit + 0.01) return null
  region.entries = [region.entries[0], ...cuts.map((y) => ({ y }))]
  region.height = maxExtent
  return maxExtent
}

/**
 * Unequal column widths: the same text is taller in a narrower column, so a
 * block's extent in a column is its measured height scaled by measured width /
 * column width, and a paragraph is cut at a line boundary only where a
 * ColWrapTable (offscreen probe: head at this column's width, tail rewrapped
 * at the next one's) makes both parts exact. Two columns take the cut that
 * minimizes the taller column, ties filling the left column first (Word's
 * line quota); more columns cut nearest the width-normalized quota. A
 * paragraph straddling the quota without a table is requested through
 * out.colWrapRequests and the pass cuts on block tops meanwhile.
 */
export function balanceUnequal(
  region: Region,
  endBi: number,
  endY: number,
  colWs: number[],
  blocks: BlockBox[],
  regionStartBi: number,
  limit: number,
  out: SliceOutputs | undefined,
): number | null {
  const startY = region.entries[0].y
  type Piece = { y: number; h: number; w?: number; cut: boolean; b: BlockBox }
  const pieces: Piece[] = []
  let contentEnd = startY
  for (let i = regionStartBi; i < endBi; i++) {
    const b = blocks[i]
    if (b.tableRows) return null
    if (b.floated) continue
    const end = textEndOf(b)
    if (end < startY + 0.01 || b.top > endY - 0.01) continue
    const y = Math.max(b.top, startY)
    const bottom = Math.min(end, endY)
    if (!b.emptyPara) contentEnd = Math.max(contentEnd, bottom)
    pieces.push({
      y,
      h: b.emptyPara ? 0 : Math.max(bottom - y, 0),
      ...(b.fixedWidthPx === undefined && b.widthPx ? { w: b.widthPx } : {}),
      cut: b.top >= startY - 0.01,
      b,
    })
  }
  if (contentEnd - startY <= 0.01) return null
  const sumW = colWs.reduce((a, w) => a + w, 0)
  const avgW = sumW / colWs.length
  const totalInk = pieces.reduce((a, p) => a + p.h * (p.w ?? avgW), 0)
  if (totalInk <= 0.01) return null
  const targetH = totalInk / sumW
  const extentIn = (p: Piece, c: number) => (p.w ? (p.h * p.w) / colWs[c] : p.h)
  const trailOf = (b: BlockBox) => b.spaceAfterPx ?? 0
  // undefined: not cuttable inside; null: cuttable, table not measured yet
  const tableOf = (p: Piece, c: number) => {
    if (!p.w || !p.b.el || p.b.keepLines || p.h <= 0.01) return undefined
    if (Math.abs(colWs[c] - colWs[c + 1]) < 0.5) return undefined
    return (
      p.b.colWraps?.find(
        (t) =>
          Math.abs(t.headWidthPx - colWs[c]) < 0.5 && Math.abs(t.tailWidthPx - colWs[c + 1]) < 0.5,
      ) ?? null
    )
  }
  type Cand = { y: number; left: number; right: number; next: number; carry: number }
  const cuts: number[] = []
  let acc = 0
  let prevCut = startY
  let from = 0
  for (let c = 0; c < colWs.length - 1; c++) {
    const last = c === colWs.length - 2
    // a probed paragraph moved whole into the next column is exact there too
    const nextExt = (p: Piece) => {
      const t = tableOf(p, c)
      return t ? t.tailH[0] + trailOf(p.b) : extentIn(p, c + 1)
    }
    const rest: number[] = new Array(pieces.length + 1).fill(0)
    for (let j = pieces.length - 1; j >= from; j--) rest[j] = rest[j + 1] + nextExt(pieces[j])
    // the ideal cut sits near the quota but narrow columns waste more than the
    // proportional estimate: probe the straddler and its neighbours
    const want = new Set<number>()
    let q = acc
    for (let j = from; j < pieces.length; j++) {
      const ext = extentIn(pieces[j], c)
      if (q < targetH + 0.01 && q + ext > targetH - 0.01) {
        for (const m of [j - 1, j, j + 1]) if (m >= from && m < pieces.length) want.add(m)
      }
      q += ext
    }
    let best: Cand | null = null
    const better = (x: Cand, y: Cand) =>
      last
        ? Math.max(x.left, x.right) < Math.max(y.left, y.right) - 0.01 ||
          (Math.abs(Math.max(x.left, x.right) - Math.max(y.left, y.right)) <= 0.01 &&
            x.left > y.left + 0.01)
        : Math.abs(x.left - targetH) < Math.abs(y.left - targetH) - 0.01 ||
          (Math.abs(Math.abs(x.left - targetH) - Math.abs(y.left - targetH)) <= 0.01 &&
            x.left > y.left + 0.01)
    const consider = (x: Cand) => {
      if (x.left <= 0.01) return
      if (!best || better(x, best)) best = x
    }
    let a = acc
    for (let j = from; j < pieces.length; j++) {
      const p = pieces[j]
      const ext = extentIn(p, c)
      if (p.cut && p.y > prevCut + 0.01)
        consider({ y: p.y, left: a, right: rest[j], next: j, carry: 0 })
      const table = tableOf(p, c)
      if (table === null) {
        if (want.has(j))
          out?.colWrapRequests?.push({
            blockTop: p.b.top,
            headWidthPx: colWs[c],
            tailWidthPx: colWs[c + 1],
          })
      } else if (table) {
        const minKeep = p.b.widowControl !== false ? 2 : 1
        for (let k = minKeep; k <= table.n - minKeep; k++) {
          const y = p.b.top + table.headH[k]
          if (y <= p.y + 0.01 || y >= endY - 0.01) continue
          const tail = Math.min(table.tailH[k] + trailOf(p.b), p.h)
          consider({
            y,
            left: a + (y - p.y),
            right: tail + rest[j + 1],
            next: j + 1,
            carry: tail,
          })
        }
      }
      a += ext
    }
    consider({ y: endY, left: a, right: 0, next: pieces.length, carry: 0 })
    const pick: Cand = best ?? { y: endY, left: a, right: 0, next: pieces.length, carry: 0 }
    cuts.push(pick.y)
    prevCut = pick.y
    acc = pick.carry
    from = pick.next
  }
  const cutEdges = [startY, ...cuts, endY].map((y) => Math.min(y, contentEnd))
  let maxExtent = 0
  for (let k = 1; k < cutEdges.length; k++)
    maxExtent = Math.max(maxExtent, cutEdges[k] - cutEdges[k - 1])
  // whole paragraphs can need more than the columns have, whose text was cut to fit
  if (maxExtent > limit + 0.01) return null
  region.entries = [region.entries[0], ...cuts.map((y) => ({ y }))]
  region.height = maxExtent
  return maxExtent
}
