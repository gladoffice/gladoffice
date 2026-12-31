// SPDX-License-Identifier: Apache-2.0
// A design as a folded leaflet (docs/spec/leaflets.md, Agents): the `setFold` op and what a
// read lists of a folded page.
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import { resolveKind } from '../export/html/kind'
import { foldProblem } from '../fold/check'
import { foldDocument, foldLayout, onSide } from '../fold/fold'
import type { ArtboardDocument, Page } from '../types'
import { FOLD_TYPES, type PageFold } from '../types-fold'
import { pageIndex, pageRef, type OpRecord } from './op-common'

export const FOLD_OP_SCHEMAS = {
  setFold: z
    .object({
      op: z.literal('setFold'),
      type: z.enum(FOLD_TYPES).nullable().describe('roll: a trifold; null: not folded'),
      direction: z
        .enum(['vertical', 'horizontal'])
        .optional()
        .describe('of the fold lines (default vertical: panels side by side)'),
      panels: z
        .array(z.number().positive().max(100_000))
        .min(2)
        .max(12)
        .optional()
        .describe(
          "panel widths in proportion, any unit, as on the outside from its left or top edge, e.g. [97, 100, 100]; accordion 3-12, cross 2-8 columns (default: the type's own)",
        ),
      page: pageRef.optional().describe('only this page (default: every page)'),
      side: z
        .enum(['outside', 'inside'])
        .optional()
        .describe(
          'with page: the side of the sheet (default outside); every page: outside and inside in turn',
        ),
    })
    .describe(
      "Fold a design's pages as a leaflet; returns each page's panels with their names, boxes and safe boxes (px) to place content in. A turned panel is printed upside down",
    ),
} as const

type SetFold = z.infer<typeof FOLD_OP_SCHEMAS.setFold>

/** a folded page's fold and its panels, in whole px */
export function foldSummary(doc: ArtboardDocument, page: Page) {
  const layout = foldLayout(doc, page)
  if (!layout) return {}
  const box = (b: { x: number; y: number; width: number; height: number }) => ({
    x: Math.round(b.x),
    y: Math.round(b.y),
    // from the rounded edges, so neighbours still meet and the last one ends with the page
    width: Math.round(b.x + b.width) - Math.round(b.x),
    height: Math.round(b.y + b.height) - Math.round(b.y),
  })
  const { panels: widths, ...fold } = page.fold!
  return {
    // a copy: in an edit the fold, or only its widths, can be a draft, which the answer outlives
    fold: { ...fold, ...(widths && { panels: [...widths] }) },
    panels: layout.panels.map(({ name, number, safe, turned, ...at }) => ({
      name: number ? `${name} ${number}` : name,
      ...box(at),
      safe: box(safe),
      ...(turned ? { turned } : {}),
    })),
  }
}

export function applyFoldOp(doc: ArtboardDocument, op: SetFold): OpRecord {
  if (resolveKind(doc) !== 'design') throw new OpError('only a design folds, not this kind')
  if (op.side && op.page === undefined)
    throw new OpError('side needs a page: without one the pages take the two sides in turn')
  const fold: PageFold | null = op.type && {
    type: op.type,
    ...(op.direction === 'horizontal' ? { direction: op.direction } : {}),
    ...(op.panels ? { panels: op.panels } : {}),
  }
  const problem = fold && foldProblem(fold)
  if (problem) throw new OpError(`a ${op.type} fold ${problem}`)
  if (op.page === undefined) foldDocument(doc, fold)
  else {
    const page = doc.pages[pageIndex(doc, op.page)]!
    if (fold) {
      page.fold = onSide(fold, op.side === 'inside')
      doc.kind = 'design'
    } else delete page.fold
  }
  return {
    op: op.op,
    pages: doc.pages.flatMap((page) =>
      page.fold ? [{ page: page.id, ...foldSummary(doc, page) }] : [],
    ),
  }
}
