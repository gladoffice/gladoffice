// SPDX-License-Identifier: Apache-2.0
// A folded page's panels, names, fold lines and safe boxes, computed from `Page.fold`
// (docs/spec/leaflets.md, Model).
import type { ArtboardDocument, Guide, Page } from '../types'
import type { PageFold } from '../types-fold'
import { defaultPanels } from './check'
import { isRtlDocument } from '../layout/direction'
import { pageHeight, pxPerInch } from '../utils/pages'
import { resizeDocument, type ScaleContent } from '../utils/resize'

const SAFE_MM = 5
/** how much narrower a roll fold's inner flap, and each flap of a gate fold, is */
const ROLL_MM = 3
const GATE_MM = 1

export type PanelName =
  | 'cover'
  | 'cover-left'
  | 'cover-right'
  | 'cover-top'
  | 'cover-bottom'
  | 'back'
  | 'flap'
  | 'outside'
  | 'inside'
  | 'opening'

interface Box {
  x: number
  y: number
  width: number
  height: number
}

export interface FoldPanel extends Box {
  name: PanelName
  /** which of the panels of that name, from 1 in reading order; absent where there is one */
  number?: number
  safe: Box
  /** printed upside down */
  turned?: true
}

export interface FoldLayout {
  panels: FoldPanel[]
  lines: Guide[]
}

/** px of the document in a millimetre of paper */
const pxPerMm = (doc: Parameters<typeof pxPerInch>[0]): number => pxPerInch(doc) / 25.4

/** the outside's panel widths, from its left (top) edge to the cover */
function panelWidths(fold: PageFold, length: number, mm: number): number[] {
  if (fold.panels) {
    const sum = fold.panels.reduce((a, b) => a + b, 0)
    return fold.panels.map((w) => (w / sum) * length)
  }
  if (fold.type === 'roll') {
    const full = (length + ROLL_MM * mm) / 3
    return [full - ROLL_MM * mm, full, full]
  }
  if (fold.type === 'gate') {
    const flap = length / 4 - (GATE_MM * mm) / 2
    return [flap, length - 2 * flap, flap]
  }
  const count = defaultPanels(fold.type)
  return Array.from({ length: count }, () => length / count)
}

type Named = Pick<FoldPanel, 'name' | 'number' | 'turned'>

/**
 * The names of one side's panels from its left, left to right. An accordion's far panel faces
 * the reader's side of the stack or its back by the count, so an even one has its back cover
 * outside and an odd one inside; a cross fold's upper row lies behind the lower one.
 */
function panelNames(fold: PageFold, count: number, rtl: boolean): Named[][] {
  const numbered = (name: PanelName, n = count): Named[] =>
    Array.from({ length: n }, (_, i) => ({ name, number: i + 1 }))
  const inside = fold.side === 'inside'
  if (fold.type === 'cross') {
    if (inside) {
      const all = numbered('inside', 2 * count)
      return [all.slice(0, count), all.slice(count)]
    }
    const lower = numbered('outside')
    const upper: Named[] = numbered('opening')
      .reverse()
      .map((panel) => ({ ...panel, turned: true }))
    lower[count - 1] = { name: 'cover' }
    if (count % 2) upper[0] = { name: 'back', turned: true }
    else lower[0] = { name: 'back' }
    return [upper, lower]
  }
  const accordion = fold.type === 'z' || fold.type === 'accordion'
  if (inside) {
    const row = numbered('inside')
    if (accordion && count % 2) row[count - 1] = { name: 'back' }
    return [row]
  }
  if (fold.type === 'half') return [[{ name: 'back' }, { name: 'cover' }]]
  if (fold.type === 'roll') return [[{ name: 'flap' }, { name: 'back' }, { name: 'cover' }]]
  // laid flat with the outside up, the flap on the left closes over the right half
  if (fold.type === 'gate') {
    const halves: [PanelName, PanelName] =
      fold.direction === 'horizontal'
        ? ['cover-bottom', 'cover-top']
        : rtl
          ? ['cover-left', 'cover-right']
          : ['cover-right', 'cover-left']
    return [[{ name: halves[0] }, { name: 'back' }, { name: halves[1] }]]
  }
  const row = numbered('outside')
  row[count - 1] = { name: 'cover' }
  if (count % 2 === 0) row[0] = { name: 'back' }
  return [row]
}

/** the panels and fold lines of a page `width` × `height` px; `mm` px in a millimetre */
export function layoutFold(
  fold: PageFold,
  width: number,
  height: number,
  mm: number,
  rtl = false,
): FoldLayout {
  const across = fold.direction !== 'horizontal'
  const [length, depth] = across ? [width, height] : [height, width]
  const sizes = panelWidths(fold, length, mm)
  // turned over, the sheet's far edge comes first
  if (fold.side === 'inside') sizes.reverse()
  const rows = panelNames(fold, sizes.length, rtl)
  const starts = sizes.map((_, i) => sizes.slice(0, i).reduce((a, b) => a + b, 0))
  const mirror = (x: number, w: number) => (rtl ? width - x - w : x)
  const panels = rows.flatMap((row, r) =>
    row.map((named, i): FoldPanel => {
      const [along, size] = [starts[i]!, sizes[i]!]
      const thick = depth / rows.length
      const box = across
        ? { x: along, y: r * thick, width: size, height: thick }
        : { x: r * thick, y: along, width: thick, height: size }
      box.x = mirror(box.x, box.width)
      const inset = Math.min(SAFE_MM * mm, box.width / 4, box.height / 4)
      return {
        ...named,
        ...box,
        safe: {
          x: box.x + inset,
          y: box.y + inset,
          width: box.width - 2 * inset,
          height: box.height - 2 * inset,
        },
      }
    }),
  )
  const at = (orient: Guide['orient'], pos: number): Guide => ({
    orient,
    pos: orient === 'v' ? mirror(pos, 0) : pos,
  })
  const lines = starts.slice(1).map((pos) => at(across ? 'v' : 'h', pos))
  if (rows.length > 1) lines.push(at(across ? 'h' : 'v', depth / 2))
  return { panels, lines }
}

/** a page's panels and fold lines; null on a page that is not folded */
export function foldLayout(doc: ArtboardDocument, page: Page | undefined): FoldLayout | null {
  if (!page?.fold) return null
  return layoutFold(page.fold, doc.width, pageHeight(doc, page), pxPerMm(doc), isRtlDocument(doc))
}

/** `fold` on the outside or the inside of its sheet */
export function onSide(fold: PageFold, inside: boolean): PageFold {
  const { side: _side, ...rest } = fold
  return inside ? { ...rest, side: 'inside' } : rest
}

/**
 * Folds every page, outside and inside in turn, or none (`null`); in place. A folded document
 * says it is a design: without a kind, two landscape pages count as a deck.
 */
export function foldDocument(doc: ArtboardDocument, fold: PageFold | null): void {
  if (fold) doc.kind = 'design'
  doc.pages.forEach((page, i) => {
    if (fold) page.fold = onSide(fold, i % 2 === 1)
    else delete page.fold
  })
}

/** Resize: the page size, then the fold chosen with it (`undefined`: as it is); in place */
export function resizeFolded(
  doc: ArtboardDocument,
  width: number,
  height: number,
  scaleContent: ScaleContent,
  fold?: PageFold | null,
): void {
  resizeDocument(doc, width, height, scaleContent)
  if (fold !== undefined) foldDocument(doc, fold)
}

/** Gives a page added after `before` the other side of its sheet; in place. */
export function foldAfter(page: Page, before: Page | undefined): void {
  if (before?.fold) page.fold = onSide(before.fold, before.fold.side !== 'inside')
}
