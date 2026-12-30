// SPDX-License-Identifier: Apache-2.0
// A save carries as many row heights, hidden rows and merges as the person made
// (docs/spec/editors/spreadsheet.md, Limits), so a run of them takes one pass over the sheet.
import {
  areasOverlap,
  parseMergeArea,
  StructuralShiftError,
  toRef,
  type AxisAttributeOp,
  type CellArea,
  type StructuralOp,
} from '../gateway/xlsx-structure'
import { MAX_GRID_ROWS } from '../shared/grid-bounds'
import { placeSheetChild } from './sheet-children'

export type RowAttributeOp = Exclude<AxisAttributeOp, { style: unknown }>
export type MergeOp = Extract<StructuralOp, { range: CellArea }>

export const isRowAttributeOp = (op: StructuralOp): op is RowAttributeOp =>
  op.kind.startsWith('set-row')
export const isMergeOp = (op: StructuralOp): op is MergeOp => 'range' in op

/** What a row without an element has: a sheet with `zeroHeight` hides every such row. */
export function unsetRow(xml: string): string {
  const head = xml.slice(0, xml.indexOf('<sheetData'))
  return /<sheetFormatPr\b[^>]*\szeroHeight="(?:1|true)"/.test(head) ? ' hidden="1"' : ''
}

/** The operations in their order, neighbours that share a pass together. */
export function opRuns(given: readonly StructuralOp[], xml: string): StructuralOp[][] {
  const runs: StructuralOp[][] = []
  // an inserted row is shown, so there it needs an element
  const ops = !unsetRow(xml)
    ? given
    : given.flatMap((op): StructuralOp[] => {
        if (op.kind !== 'insert-rows') return [op]
        const end = op.index + op.count - 1
        return [op, { kind: 'set-rows-hidden', start: op.index, end, hidden: false }]
      })
  for (const op of ops) {
    const last = runs.at(-1)
    if (last && [isRowAttributeOp, isMergeOp].some((is) => is(op) && is(last[0]!))) last.push(op)
    else runs.push([op])
  }
  return runs
}

function rowValues(op: RowAttributeOp): [name: string, value: number | false][] {
  if ('hidden' in op) return [['hidden', op.hidden && 1]]
  if ('size' in op)
    return [
      ['ht', op.size !== null && Math.round(op.size * 100) / 100],
      ['customHeight', op.size !== null && !op.fitted && 1],
    ]
  const level: [string, number | false] = ['outlineLevel', op.level > 0 && op.level]
  return op.collapsed === undefined ? [level] : [level, ['collapsed', op.collapsed && 1]]
}

function withRowOp(attributes: string, op: RowAttributeOp): string {
  for (const [name, value] of rowValues(op)) {
    attributes = attributes.replace(new RegExp(`\\s+${name}="[^"]*"`), '')
    if (value !== false) attributes += ` ${name}="${value}"`
  }
  return attributes
}

/**
 * Sets heights, visibility and outline levels on the rows. A row the file has no element for
 * is made only when it is to differ from one without; a span past the grid's end is cut there.
 */
export function applyRowAttributes(xml: string, ops: readonly RowAttributeOp[]): string {
  const byStart = ops.map((_, index) => index).sort((a, b) => ops[a]!.start - ops[b]!.start)
  let nextOp = 0
  /** the ops over the row in hand, in their own order */
  let open: number[] = []
  const rowAttributes = (attributes: string, row: number): string => {
    const opened = nextOp
    while (nextOp < byStart.length && ops[byStart[nextOp]!]!.start <= row) nextOp += 1
    open.push(...byStart.slice(opened, nextOp))
    if (nextOp > opened) open.sort((a, b) => a - b)
    open = open.filter((index) => ops[index]!.end >= row)
    return open.reduce((text, index) => withRowOp(text, ops[index]!), attributes)
  }
  let row = 0
  const unset = unsetRow(xml)
  const missingRows = (until: number): string => {
    let made = ''
    while (row < until) {
      const attributes = rowAttributes(unset, row)
      if (attributes !== unset) made += `<row r="${row + 1}"${attributes}/>`
      const next = byStart[nextOp]
      row = open.length > 0 ? row + 1 : next === undefined ? until : ops[next]!.start
    }
    row = until
    return made
  }
  let ended = false
  const result = xml.replace(
    /<row\b([^>]*?)(\/>|>)|<\/sheetData>|<sheetData\s*\/>/g,
    (tag, attributes: string | undefined, close: string) => {
      if (ended) return tag
      if (attributes === undefined) {
        ended = true
        const rows = missingRows(MAX_GRID_ROWS)
        if (tag === '</sheetData>') return rows + tag
        return rows ? `<sheetData>${rows}</sheetData>` : tag
      }
      const own = Number(/(?:^|\s)r="([0-9]+)"/.exec(attributes)?.[1] ?? row + 1) - 1
      if (own < row) return tag
      const before = missingRows(own)
      row = own + 1
      return `${before}<row${rowAttributes(attributes, own)}${close}`
    },
  )
  if (!ended && missingRows(MAX_GRID_ROWS))
    throw new StructuralShiftError('Worksheet has no sheetData element.')
  return result
}

/** Merges and unmerges areas; a merge takes the place of every one it touches. */
export function applyMergeOps(xml: string, ops: readonly MergeOp[]): string {
  const section = /<mergeCells\b[^>]*?(?:\/>|>[\s\S]*?<\/mergeCells>)/.exec(xml)?.[0]
  const existing = /<mergeCell\b[^>]*\bref="([^"]+)"[^>]*?(?:\/>|><\/mergeCell>)/g
  let merges = [...(section ?? '').matchAll(existing)].map(([element, ref]) => ({
    element,
    area: parseMergeArea(ref!),
  }))
  for (const { kind, range } of ops) {
    const cell = range.startRow === range.endRow && range.startColumn === range.endColumn
    if (kind === 'merge-cells' && cell) continue
    merges = merges.filter(({ area }) => !area || !areasOverlap(area, range))
    if (kind === 'merge-cells')
      merges.push({ element: `<mergeCell ref="${toRef(range)}"/>`, area: range })
  }
  const elements = merges.map(({ element }) => element).join('')
  const next = elements && `<mergeCells count="${merges.length}">${elements}</mergeCells>`
  if (section !== undefined) return xml.replace(section, () => next)
  return next ? placeSheetChild(xml, 'mergeCells', next) : xml
}
