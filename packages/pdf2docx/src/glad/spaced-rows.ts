// SPDX-License-Identifier: Apache-2.0
import type { Rect } from '../geometry'
import type { LineUnit, UnitRow } from '../analyze/units'

interface SpacedLimits {
  gapRatio: number
  alignEms: number
  pitchRatio: number
}

const MIN_ROWS = 3
const MIN_COLS = 3

// The rows of a table without lines that stand further apart than running text: each row in the
// set belongs to the row above it. Being so far apart they need more than closeness, or the
// columns of a page and labels set side by side would become tables.
export function spacedRows(rows: UnitRow[], limits: SpacedLimits): Set<UnitRow> {
  const joined = new Set<UnitRow>()
  let run: UnitRow[] = []
  for (const row of rows) {
    const last = run.at(-1)
    if (last && isGrid([...run, row], limits)) run.push(row)
    else run = last && isGrid([last, row], limits) ? [last, row] : [row]
    if (run.length >= MIN_ROWS && !isContents(run))
      for (const next of run.slice(1)) joined.add(next)
  }
  return joined
}

// numbered headings with their pages: a contents list too short for detectTocRows
function isContents(rows: UnitRow[]): boolean {
  const pages = rows.map((row) => Number(textOf(row.units.at(-1)!)))
  return (
    rows.every((row) => /^[\divxlc.]+\)?$/i.test(textOf(row.units[0]!))) &&
    pages.every((page, i) => page > 0 && page >= (pages[i - 1] ?? 0))
  )
}

const textOf = (unit: LineUnit) =>
  unit.chars
    .map((ch) => ch.text)
    .join('')
    .trim()

function isEven(rows: UnitRow[], { gapRatio, pitchRatio }: SpacedLimits): boolean {
  const pitches: number[] = []
  for (let i = 1; i < rows.length; i++) {
    const above = rows[i - 1]!
    const row = rows[i]!
    const height = Math.max(above.box.y1 - above.box.y0, row.box.y1 - row.box.y0)
    if (above.box.y0 - row.box.y1 > gapRatio * height) return false
    pitches.push(above.baseline - row.baseline)
  }
  return Math.max(...pitches) <= pitchRatio * Math.min(...pitches)
}

const EDGES: ((box: Rect) => number)[] = [
  (box) => box.x0,
  (box) => box.x1,
  (box) => (box.x0 + box.x1) / 2,
]

function isGrid(rows: UnitRow[], limits: SpacedLimits): boolean {
  const cols = rows[0]!.units.length
  if (cols < MIN_COLS || rows.some((row) => row.units.length !== cols)) return false
  return (
    isEven(rows, limits) &&
    rows[0]!.units.every((unit, col) =>
      EDGES.some((edge) => {
        const at = rows.map((row) => edge(row.units[col]!.box))
        return Math.max(...at) - Math.min(...at) <= limits.alignEms * unit.fontSize
      }),
    )
  )
}
