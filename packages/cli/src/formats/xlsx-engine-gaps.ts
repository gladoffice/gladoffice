// SPDX-License-Identifier: Apache-2.0
// The formulas whose engine result cannot be trusted (docs/spec/editors/spreadsheet.md, A
// brand-new CLI workbook gets the engine's values): IFERROR and its like turn a function the
// engine lacks into an ordinary value, in the same formula or further down the chain.
import { columnIndex } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { encodeXlsxEscapes } from '@gladoffice/xlsx-gateway/gateway/xlsx-escapes'
import { scanSheetRanges } from '@gladoffice/xlsx-gateway/gateway/sheet-references'
import type { XlsxEngineClient } from './xlsx-engine'
import type { Bounds, SheetCell } from './xlsx-formulas'
import type { RecalcResult } from './xlsx'

interface Formula extends SheetCell {
  formula: string
}

/** The engine computes these for some arguments only. */
const PARTIAL = new Set(['CELL', 'INFO'])
const QUOTED = /"(?:[^"]|"")*"|'(?:[^']|'')*'/g
const FUNCTION = /([\p{L}_][\p{L}\p{N}_.]*)\(/gu

export const gapKey = (cell: SheetCell) =>
  `${cell.sheetName.toLowerCase()} ${cell.row} ${cell.column}`

const functionsIn = (formula: string) =>
  [...formula.replace(QUOTED, '""').matchAll(FUNCTION)].map((match) =>
    match[1]!.toUpperCase().replace(/^(?:_XLFN\.|_XLWS\.)+/, ''),
  )

/** The functions the engine does not know: it answers #NAME? to a call without arguments. */
async function lackedFunctions(
  client: XlsxEngineClient,
  path: string,
  sheet: string,
  names: readonly string[],
): Promise<Set<string>> {
  const lacked = new Set(PARTIAL)
  const at = (row: number) => ({ sheet, row, column: 16_383 })
  for (let from = 0; from < names.length; from += 1000) {
    const batch = names.slice(from, from + 1000)
    const { cells } = (await client.recalcCells({
      path,
      edits: batch.map((name, row) => ({ ...at(row), input: `=${name}()` })),
      reads: [
        {
          sheet,
          range: { startRow: 0, endRow: batch.length - 1, startColumn: 16_383, endColumn: 16_383 },
        },
      ],
    })) as RecalcResult
    for (const cell of cells) if (cell.formatted === '#NAME?') lacked.add(batch[cell.row]!)
  }
  return lacked
}

function boundsOf(address: string): Bounds {
  const [first = '', last = first] = address.replaceAll('$', '').split(':')
  const row = (end: string, whole: number) => Number(/\d+/.exec(end)?.[0] ?? whole + 1) - 1
  const column = (end: string, whole: number) => {
    const letters = /[a-z]+/i.exec(end)?.[0]
    return letters ? columnIndex(letters.toUpperCase()) : whole
  }
  const rows = [row(first, 0), row(last, 1_048_575)]
  const columns = [column(first, 0), column(last, 16_383)]
  return {
    startRow: Math.min(...rows),
    endRow: Math.max(...rows),
    startColumn: Math.min(...columns),
    endColumn: Math.max(...columns),
  }
}

/** The cells a formula names; null when some it reads cannot be told from its text (a name, a
 * table, a 3-D or a computed reference). */
function reads(cell: Formula): { sheet: string; range: Bounds }[] | null {
  const out: { sheet: string; range: Bounds }[] = []
  let rest = ''
  let at = 0
  for (const { first, second, start, end } of scanSheetRanges(cell.formula)) {
    if (!first.address || first.qualifier?.last !== undefined) return null
    out.push({
      sheet: (first.qualifier?.first ?? cell.sheetName).toLowerCase(),
      range: boundsOf(second ? `${first.address}:${second.address}` : first.address),
    })
    rest += `${cell.formula.slice(at, start)}0`
    at = end
  }
  rest = (rest + cell.formula.slice(at)).replace(QUOTED, '""')
  if (/\[|\b(?:INDIRECT|OFFSET)\(|\)\s*:|:\s*[\p{L}_]/iu.test(rest)) return null
  const names = rest
    .replace(FUNCTION, '(')
    .replace(/#[\p{L}/0-9]+[!?]?|\b\d[\d.]*(?:E[+-]?\d+)?|\b(?:TRUE|FALSE)\b/giu, '')
  return /[\p{L}_\\]/u.test(names) ? null : out
}

/**
 * The formulas (`gapKey`) that use a function the engine lacks or an escaped text, those in
 * `failed` (the engine could not compute them), and every formula that reads one of them,
 * directly or through others.
 */
export async function engineGaps(
  client: XlsxEngineClient,
  path: string,
  formulas: readonly Formula[],
  names: readonly { formula: string }[],
  failed: readonly SheetCell[],
): Promise<Set<string>> {
  const found = new Set(failed.map(gapKey))
  if (!formulas.length) return found
  const texts = [...formulas, ...names].map((cell) => cell.formula)
  const used = [...new Set(texts.flatMap(functionsIn))]
  const lacked = await lackedFunctions(client, path, formulas[0]!.sheetName, used)
  // the vendored engine computes with a formula's escapes undecoded
  const gap = ({ formula }: { formula: string }) =>
    encodeXlsxEscapes(formula) !== formula || functionsIn(formula).some((name) => lacked.has(name))
  for (const cell of formulas) if (gap(cell)) found.add(gapKey(cell))
  if (!found.size && !names.some(gap)) return found

  const isSingle = (range: Bounds) =>
    range.startRow === range.endRow && range.startColumn === range.endColumn
  const readers = new Map<string, { sheet: string; range: Bounds; keys: string[] }>()
  for (const cell of formulas) {
    const read = reads(cell)
    if (!read) found.add(gapKey(cell))
    for (const { sheet, range } of read ?? []) {
      const id = isSingle(range)
        ? `${sheet} ${range.startRow} ${range.startColumn}`
        : `${sheet} ${Object.values(range).join(' ')}`
      const known = readers.get(id)
      if (known) known.keys.push(gapKey(cell))
      else readers.set(id, { sheet, range, keys: [gapKey(cell)] })
    }
  }
  let ranges = [...readers.values()].filter(({ range }) => !isSingle(range))
  // a Set's loop also reaches what is added while it runs
  for (const key of found) {
    for (const reader of readers.get(key)?.keys ?? []) found.add(reader)
    const [, sheet, row, column] = /^(.*) (\d+) (\d+)$/s.exec(key)!
    // a range is done once one of its cells is found
    ranges = ranges.filter((entry) => {
      const { range } = entry
      const hit =
        entry.sheet === sheet &&
        range.startRow <= +row! &&
        +row! <= range.endRow &&
        range.startColumn <= +column! &&
        +column! <= range.endColumn
      if (hit) for (const reader of entry.keys) found.add(reader)
      return !hit
    })
  }
  return found
}
