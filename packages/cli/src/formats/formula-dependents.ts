// SPDX-License-Identifier: Apache-2.0
import {
  FORMULA_REFERENCE_PATTERN,
  qualifierMatches,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import { parseAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'

/** A cell keyed by the workbook's original sheet name, at its final position. */
export interface SheetCell {
  sheetName: string
  row: number
  column: number
}

export interface FormulaCell extends SheetCell {
  /** formula text as stored in the written file (final sheet names) */
  formula: string
}

interface Area {
  startRow: number
  endRow: number
  startColumn: number
  endColumn: number
}

const MAX_ROW = 1_048_575
const MAX_COLUMN = 16_383
export const cellKey = (c: SheetCell) => `${c.sheetName} ${c.row} ${c.column}`

/** Functions whose references are computed at run time: the text does not name them. */
const DYNAMIC_REFERENCE = /\b(?:INDIRECT|OFFSET)\s*\(/i

/**
 * The references a formula names, or null when it reaches cells the text does
 * not spell out: defined names, table or external references, 3D references,
 * INDIRECT and OFFSET.
 */
function references(formula: string): { qualifier?: string; area: Area }[] | null {
  const refs: { qualifier?: string; area: Area }[] = []
  const segments = formula.replace(/^=/, '').split('"')
  for (let i = 0; i < segments.length; i += 2) {
    const code = segments[i] ?? ''
    if (code.includes('[') || DYNAMIC_REFERENCE.test(code)) return null
    const rest = code.replace(FORMULA_REFERENCE_PATTERN, (_all, lead: string, q, token: string) => {
      refs.push({ ...(q ? { qualifier: q as string } : {}), area: toArea(token) })
      return `${lead} `
    })
    // an identifier left over that is not a function call is a name the text cannot resolve
    for (const m of rest.matchAll(/[\p{L}_][\p{L}\p{N}_.]*/gu)) {
      if (m.index > 0 && /[\p{L}\p{N}_.$'!#]/u.test(rest[m.index - 1] ?? '')) continue
      if (/^(?:TRUE|FALSE)$/i.test(m[0])) continue
      if (!/^\s*\(/.test(rest.slice(m.index + m[0].length))) return null
    }
  }
  return refs
}

function toArea(token: string): Area {
  const [a = '', b = a] = token.replaceAll('$', '').split(':')
  if (/^[0-9]+$/.test(a)) {
    const rows = [Number(a) - 1, Number(b) - 1]
    return {
      startRow: Math.min(...rows),
      endRow: Math.max(...rows),
      startColumn: 0,
      endColumn: MAX_COLUMN,
    }
  }
  if (/^[A-Z]+$/.test(a)) {
    const cols = [parseAddress(`${a}1`).column, parseAddress(`${b}1`).column]
    return {
      startRow: 0,
      endRow: MAX_ROW,
      startColumn: Math.min(...cols),
      endColumn: Math.max(...cols),
    }
  }
  const p = parseAddress(a)
  const q = parseAddress(b)
  return {
    startRow: Math.min(p.row, q.row),
    endRow: Math.max(p.row, q.row),
    startColumn: Math.min(p.column, q.column),
    endColumn: Math.max(p.column, q.column),
  }
}

/** Cells of one sheet, found by position: by lookup for small areas, by scan for large ones. */
class SheetIndex<T extends SheetCell> {
  private readonly bySheet = new Map<string, { list: T[]; at: Map<string, T> }>()
  constructor(cells: readonly T[]) {
    for (const cell of cells) {
      let sheet = this.bySheet.get(cell.sheetName)
      if (!sheet) this.bySheet.set(cell.sheetName, (sheet = { list: [], at: new Map() }))
      sheet.list.push(cell)
      sheet.at.set(cellKey(cell), cell)
    }
  }
  at(cell: SheetCell): T | undefined {
    return this.bySheet.get(cell.sheetName)?.at.get(cellKey(cell))
  }
  *within(sheetName: string, a: Area): Generator<T> {
    const sheet = this.bySheet.get(sheetName)
    if (!sheet) return
    const size = (a.endRow - a.startRow + 1) * (a.endColumn - a.startColumn + 1)
    if (size <= sheet.list.length) {
      for (let row = a.startRow; row <= a.endRow; row++)
        for (let column = a.startColumn; column <= a.endColumn; column++) {
          const cell = sheet.at.get(cellKey({ sheetName, row, column }))
          if (cell) yield cell
        }
      return
    }
    for (const c of sheet.list)
      if (
        c.row >= a.startRow &&
        c.row <= a.endRow &&
        c.column >= a.startColumn &&
        c.column <= a.endColumn
      )
        yield c
  }
}

/**
 * Keys (`sheet row column`) of the `roots` whose value the written cells may
 * have changed: a written formula, or one referencing, directly or through
 * other formulas, a written cell. A formula with references the text does not
 * spell out, or in a reference cycle, counts as changed. See docs/spec/ai.md,
 * "Spreadsheet caches".
 */
export function changedFormulas(
  roots: readonly SheetCell[],
  formulas: readonly FormulaCell[],
  written: readonly SheetCell[],
  /** original → final sheet names; formula text names the final ones */
  renames: Record<string, string>,
): Set<string> {
  const writtenAt = new SheetIndex(written)
  const formulaAt = new SheetIndex(formulas)
  const sheets = [...new Set([...formulas, ...written].map((c) => c.sheetName))]
  /** `true` stands for "a written cell or a reference that cannot be followed" */
  function* precedents(cell: FormulaCell): Generator<FormulaCell | true> {
    const refs = references(cell.formula)
    if (refs === null || !writtenAt.within(cell.sheetName, pointArea(cell)).next().done) {
      yield true
      return
    }
    for (const { qualifier, area } of refs) {
      const targets = qualifier
        ? sheets.filter((s) => qualifierMatches(qualifier, renames[s] ?? s))
        : [cell.sheetName]
      for (const sheet of targets) {
        if (!writtenAt.within(sheet, area).next().done) yield true
        yield* formulaAt.within(sheet, area)
      }
    }
  }
  // Iterative depth-first search: a running total is a reference chain as long as the sheet.
  const state = new Map<string, 'open' | boolean>()
  for (const at of roots) {
    const root = formulaAt.at(at)
    if (!root || state.has(cellKey(root))) continue
    state.set(cellKey(root), 'open')
    const stack = [{ cell: root, next: precedents(root) }]
    while (stack.length) {
      const top = stack[stack.length - 1]!
      const step = top.next.next()
      if (step.done) {
        state.set(cellKey(top.cell), false)
        stack.pop()
        continue
      }
      const found = step.value
      if (found !== true && !state.has(cellKey(found))) {
        state.set(cellKey(found), 'open')
        stack.push({ cell: found, next: precedents(found) })
        continue
      }
      // a hit (or an open cell: a cycle) changes every formula on the path
      if (found === true || state.get(cellKey(found)) !== false) {
        for (const frame of stack) state.set(cellKey(frame.cell), true)
        stack.length = 0
      }
    }
  }
  return new Set(roots.map(cellKey).filter((k) => state.get(k) === true))
}

const pointArea = (c: SheetCell): Area => ({
  startRow: c.row,
  endRow: c.row,
  startColumn: c.column,
  endColumn: c.column,
})
