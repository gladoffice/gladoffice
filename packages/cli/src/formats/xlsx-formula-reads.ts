// SPDX-License-Identifier: Apache-2.0
// The cells a formula reads, to find what rests on a cell the local engine cannot compute
// (docs/spec/ai.md, sheet check).
import { extractFunctionNames } from '@gladoffice/sheets-core/formula-functions'
import { columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { areasOf, type Area } from '@gladoffice/xlsx-gateway/glad/move-references'
import {
  formatSheetQualifier,
  scanSheetRanges,
} from '@gladoffice/xlsx-gateway/glad/sheet-references'
import type { OpenedWorkbook } from './xlsx'

/** An area of a sheet (its name in lower case), or any cell of the workbook. */
export type Read = { sheet: string; area: Area } | 'any'

// strings; quoted sheet names, stepped over; calls that ask where a cell is or what it holds,
// not for its value; `Table[asked]`
const TOKENS = new RegExp(
  String.raw`"[^"]*"|'(?:[^']|'')*'|\b((?:ROW|COLUMN)S?|ISFORMULA)\([^()]*\)` +
    String.raw`|([\p{L}_\\][\p{L}\p{M}\p{N}_.\\]*)\[((?:'[\s\S]|[^[\]']|\[(?:'[\s\S]|[^[\]'])*\])*)\]`,
  'giu',
)
const ITEMS = /(?:^|\[)((?:'[\s\S]|[^[\]'])+)(?:$|\])/g
/** Only absolute names read the same area at every use. */
const NAMED_AREA = /^(?:\$[A-Z]+\$\d+(?::\$[A-Z]+\$\d+)?|\$[A-Z]+:\$[A-Z]+|\$\d+:\$\d+)$/i

/**
 * What the formulas of `wb` read; undefined for one that holds what the engine cannot read: a
 * reference into another workbook or over several sheets, a name or a table it does not know.
 */
export function formulaReads(wb: Pick<OpenedWorkbook, 'sheets' | 'definedNames'>) {
  const tables = new Map(
    wb.sheets.flatMap(({ name: sheet, tables = [] }) =>
      tables.map((table) => [table.name?.toLowerCase(), { ...table, sheet }] as const),
    ),
  )
  // two sheets can each have the name
  const names = new Map<string, string[]>()
  for (const { name, formula } of wb.definedNames ?? []) {
    const key = name.toLowerCase()
    names.set(key, [...(names.get(key) ?? []), formula])
  }

  function tableArea(name: string, asked: string): string | undefined {
    const table = tables.get(name.toLowerCase())
    if (!table) return undefined
    const { startRow, endRow, startColumn, endColumn } = table.range
    const columns = table.columns?.map((column) => column.toLowerCase()) ?? []
    const found = [...asked.matchAll(ITEMS)]
      .map(([, item]) => item!.replace(/'([\s\S])/g, '$1').toLowerCase())
      .filter((item) => !item.startsWith('#'))
      .map((item) => columns.indexOf(item))
    const [first, last] =
      found.length && !found.includes(-1)
        ? [startColumn + Math.min(...found), startColumn + Math.max(...found)]
        : [startColumn, endColumn]
    const area = `$${columnLabel(first)}$${startRow + 1}:$${columnLabel(last)}$${endRow + 1}`
    return `${formatSheetQualifier(table.sheet)}!${area}`
  }

  function namedAreas(name: string): Read[] | undefined {
    const reads: Read[] = []
    for (const formula of names.get(name.toLowerCase()) ?? [tableArea(name, '') ?? '']) {
      const { qualifier, address = '' } = scanSheetRanges(formula)[0]?.first ?? {}
      if (!qualifier || qualifier.last || !address || formula !== `${qualifier.text}!${address}`)
        return undefined
      if (!NAMED_AREA.test(address)) return ['any']
      reads.push({ sheet: qualifier.first.toLowerCase(), area: areasOf(address)[0]! })
    }
    return reads
  }

  return (formula: string, home: string): Read[] | undefined => {
    let unknown = false
    const text = formula.replace(TOKENS, (match, place?: string, table?: string, asked = '') => {
      if (match.startsWith('"')) return '""'
      if (place) return '0'
      if (!table) return match
      const area = tableArea(table, asked)
      unknown ||= !area
      return area ?? '0'
    })
    const calls = extractFunctionNames(text)
    const reads: Read[] = calls.some((name) => /^(INDIRECT|OFFSET)$/.test(name)) ? ['any'] : []
    // LET and LAMBDA give names of their own
    const ownNames = calls.some((name) => /^(LET|LAMBDA)$/.test(name))
    let [rest, at] = ['', 0]
    for (const { first, second, start, end } of scanSheetRanges(text, true)) {
      rest += text.slice(at, start)
      at = end
      const { qualifier, address, name, external } = first
      if (external || qualifier?.last !== undefined) return undefined
      if (address) {
        const area = areasOf(second ? `${address}:${second.address}` : address)[0]!
        reads.push({ sheet: (qualifier?.first || home).toLowerCase(), area })
      } else if (name && !/^\s*\(/.test(text.slice(end)) && !/^(TRUE|FALSE)$/i.test(name)) {
        const areas = namedAreas(name)
        unknown ||= !areas && !ownNames
        reads.push(...(areas ?? []))
      }
    }
    if (unknown) return undefined
    // a range whose end a function gives (`A1:INDEX(…)`)
    return (rest + text.slice(at)).includes(':') ? ['any'] : reads
  }
}
