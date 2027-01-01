// SPDX-License-Identifier: Apache-2.0
import { sharedCells, withoutReferenceOperators } from './reference-operators'
import { editSheetReferences, scanSheetRanges } from './sheet-references'
import type { CellCoordinates } from '../domain/cell-address'
import type { Area } from './move-references'

// The one reader of table references in formula text (docs/spec/editors/spreadsheet.md, Table
// references).

const ITEM = String.raw`(?:'[\s\S]|[^[\]'])*`
// a string literal and a quoted sheet name are matched to be stepped over
const TOKENS = new RegExp(
  String.raw`"[^"]*"|'(?:[^']|'')*'|([\p{L}_\\][\p{L}\p{M}\p{N}_.\\]*)?\[((?:'[\s\S]|[^[\]']|\[${ITEM}\])*)\]`,
  'gu',
)
const ITEMS = new RegExp(String.raw`\[(${ITEM})\]`, 'g')

/** The formula with `edit`'s text for each `Table[asked]`; what `edit` leaves undefined stays.
 *  With `unqualified`, an empty table name means a reference inside its own table.
 *  `isEnd`: it is one end of a range, beside a colon. */
export function editTableReferences(
  formula: string,
  edit: (table: string, asked: string, isEnd: boolean) => string | undefined,
  unqualified = false,
): string {
  return formula.replace(TOKENS, (match, table?: string, asked?: string, given?: number) => {
    const at = Number(given)
    // after a '!' the name is another workbook's
    if (asked === undefined || formula[at - 1] === '!') return match
    if (
      table === undefined &&
      (!unqualified || /^[\p{L}\p{N}_.\\!']/u.test(formula.slice(at + match.length)))
    )
      return match
    const isEnd =
      formula.slice(0, at).trimEnd().endsWith(':') ||
      formula
        .slice(at + match.length)
        .trimStart()
        .startsWith(':')
    return edit(table ?? '', asked, isEnd) ?? match
  })
}

/** The formula with the table's name for what a person writes without it inside the table:
 *  `[@Cost]`, `[Cost]`. Before a name or a '!' a bracket is another workbook. */
export const withTableName = (formula: string, name: string): string =>
  editTableReferences(formula, (table, asked) => (table ? undefined : `${name}[${asked}]`), true)

/** Excel shows a table's own column without the table's name and takes it from a file so:
 *  XlsxWriter writes every total as `SUBTOTAL(109,[Qty])`. The engine needs the name. */
export function nameOwnTable(
  cell: { row: number; column: number; formula?: string | undefined },
  tables: readonly { name?: string | undefined; range: Area }[],
): string | undefined {
  if (!cell.formula?.includes('[')) return
  const own = ownTableName(cell, tables)
  if (own) return withTableName(cell.formula, own)
}

export function ownTableName(
  cell: { row: number; column: number },
  tables: readonly { name?: string | undefined; range: Area }[],
) {
  return tables.find(
    ({ range }) =>
      cell.row >= range.startRow &&
      cell.row <= range.endRow &&
      cell.column >= range.startColumn &&
      cell.column <= range.endColumn,
  )?.name
}

export function leavingTable(
  formula: string,
  from: CellCoordinates,
  to: CellCoordinates,
  before: readonly { name: string; range: Area }[],
  after: readonly { name: string; range: Area }[],
): string {
  if (!formula.includes('[')) return formula
  const name = ownTableName(from, before)
  if (!name || name === ownTableName(to, after)) return formula
  const named = withTableName(formula, name)
  return named === formula ? formula : withStoredRows(named)
}

/** `asked` with `edit`'s text for each `[item]`; undefined when it is one item without brackets. */
export const editItems = (asked: string, edit: (item: string) => string) =>
  asked.replace(/'[\s\S]/g, '').includes('[')
    ? asked.replace(ITEMS, (_, item) => `[${edit(item)}]`)
    : undefined

/** Excel writes a line break in the name of a column as CR LF in a formula, as LF in the table. */
export const itemName = (item: string) => item.replace(/'([\s\S])/g, '$1').replaceAll('\r\n', '\n')
export const asItem = (name: string) => name.replace(/[[\]#'@]/g, "'$&")

/** What `Table[asked]` asks for: its parts (`#Data`, `#This Row`…) and its columns, in lower case. */
export function tableRequest(asked: string): { parts: string[]; columns: string[] } {
  const [, row, rest] = /^(\s*@)?([\s\S]*)$/.exec(asked)!
  const inBrackets = [...rest!.matchAll(ITEMS)].map(([, item]) => item!)
  const items = inBrackets.length > 0 ? inBrackets : rest!.trim() === '' ? [] : [rest!]
  return {
    parts: [...(row ? ['#This Row'] : []), ...items.filter((item) => item.startsWith('#'))].map(
      (part) => part.toLowerCase(),
    ),
    columns: items
      .filter((item) => !item.startsWith('#'))
      .map((item) => itemName(item).toLowerCase()),
  }
}

/** The table's name alone, for its data. */
const BARE_NAME =
  /"[^"]*"|'(?:[^']|'')*'|\[(?:'[^]|[^[\]']|\[(?:'[^]|[^\]'])*\])*\]|(?<![\p{L}\p{N}_.\\!\]#])([\p{L}_\\][\p{L}\p{M}\p{N}_.\\]*)(?![\p{L}\p{M}\p{N}_.\\([!])/gu
const LET_OR_LAMBDA = /(?<![\p{L}\p{N}_])(LET|LAMBDA)\s*\(/iu
const LET_TOKENS =
  /"[^"]*"|'(?:[^']|'')*'|\[(?:'[^]|[^[\]']|\[(?:'[^]|[^\]'])*\])*\]|[(){},]|(?<=([(,]?)\s*)([\p{L}_\\][\p{L}\p{M}\p{N}_.\\]*)(?=\s*([,(]?))/gu

/** The calls of `LET` and `LAMBDA` in the formula, with the names each gives, in lower case: one may
 *  be spelled like a table. Such a name is the whole of an argument, in a `LET` of every second one. */
function variablesOf(formula: string) {
  const found: { name: string; at: number; from: number; to: number; names: Set<string> }[] = []
  if (!LET_OR_LAMBDA.test(formula)) return found
  const open = (name: string, from: number) => ({
    name,
    at: 0,
    from,
    to: Infinity,
    names: new Set<string>(),
  })
  const calls = [open('', 0)]
  let called = ''
  for (const { 0: text, 1: before, 2: name, 3: after, index } of formula.matchAll(LET_TOKENS)) {
    const call = calls.at(-1)!
    if (text === '(' || text === '{') {
      calls.push(open(called, index))
      found.push(calls.at(-1)!)
    } else if ((text === ')' || text === '}') && calls.length > 1) calls.pop()!.to = index
    else if (text === ',') call.at += 1
    else if (name && before && after === ',')
      if (call.name === 'LAMBDA' || (call.name === 'LET' && call.at % 2 === 0))
        call.names.add(name.toLowerCase())
    called = name && after === '(' ? name.toUpperCase().replace(/^_XLFN\./, '') : ''
  }
  return found
}
/** The formula with `Items[]` for a table's name alone. */
export function withBrackets(formula: string, isTable: (name: string) => boolean): string {
  const calls = variablesOf(formula)
  const isVariable = (name: string, index: number) =>
    calls.some(({ from, to, names }) => from < index && index < to && names.has(name))
  return formula.replace(BARE_NAME, (match, name: string | undefined, index: number) =>
    name && isTable(name) && !isVariable(name.toLowerCase(), index) ? `${name}[]` : match,
  )
}

/** The cells these parts of a table stand for, in these columns or in all of them: undefined for a
 *  part Excel does not have, null where the table has no such row. */
export function tableArea(
  { area, headers, totals }: { area: Area; headers: number; totals: number },
  parts: readonly string[],
  columns: readonly number[],
): Area | null | undefined {
  const [first, last] = [area.startRow + headers, area.endRow - totals]
  const rows = (parts.length > 0 ? parts : ['#data']).map(
    (part) =>
      ({
        '#all': [area.startRow, area.endRow],
        '#data': [first, last],
        '#headers': [area.startRow, first - 1],
        '#totals': [last + 1, area.endRow],
      })[part],
  )
  if (rows.includes(undefined)) return undefined
  const across = columns.length > 0 ? columns : [area.startColumn, area.endColumn]
  const startRow = Math.min(...rows.map((row) => row![0]!))
  const endRow = Math.max(...rows.map((row) => row![1]!))
  if (startRow > endRow) return null
  return { startRow, endRow, startColumn: Math.min(...across), endColumn: Math.max(...across) }
}

/** `Items[@Cost]` is how a person writes it; a file with it is damaged for Excel. */
export const withStoredRows = (formula: string): string =>
  editTableReferences(formula, (table, asked) => {
    const rest = /^\s*@\s*([\s\S]*)$/.exec(asked)?.[1]
    if (!rest) return rest === '' ? `${table}[#This Row]` : undefined
    return `${table}[[#This Row],${rest.startsWith('[') ? rest : `[${rest}]`}]`
  })

/** Whether what a name calculates means the same written out in any cell: constants, fixed cells
 *  and totals of fixed ranges or table columns under operators. Excel calculates a name as an
 *  array, so a range anywhere else could give another result in a cell. */
function readsAlikeAnywhere(body: string): boolean {
  let plain = editTableReferences(body, (_, asked) => {
    const { parts, columns } = tableRequest(asked)
    return !parts.length && columns.length === 1 ? '?' : undefined
  })
  for (const { first, second, start, end } of scanSheetRanges(plain, true).reverse()) {
    const { address, qualifier, external } = first
    if (/^(?:TRUE|FALSE)$/i.test(first.name) && !qualifier) continue
    if (first.name && plain[end] === '(' && !qualifier) continue
    if (!qualifier || qualifier.last || external) return false
    const ends = [...address.split(':'), ...(second ? [second.address] : [])]
    if (!ends.every(isFixed)) return false
    plain = plain.slice(0, start) + (ends.length > 1 ? '?' : '1') + plain.slice(end)
  }
  // each value, total and pair of brackets becomes 1, from the inside out, until nothing changes
  plain = plain.replace(/"[^"]*"|\b(?:TRUE|FALSE)\b|(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?/gi, '1')
  for (let before = ''; before !== plain;) {
    before = plain
    plain = plain.replace(CALCULATED, '1')
  }
  return ONE_VALUE.test(plain)
}
const isFixed = (end: string) => end !== '' && /^(?:\$[A-Z]+)?(?:\$\d+)?$/i.test(end)
const VALUE = String.raw`[1\s+\-*/^&%=<>]+`
const ONE_VALUE = new RegExp(`^${VALUE}$`)
const CALCULATED = new RegExp(
  String.raw`\b(?:SUM|AVERAGE|COUNTA?|MIN|MAX)\((?:\?|${VALUE})(?:,(?:\?|${VALUE}))*\)|(?<![\p{L}\p{N}_.])\(${VALUE}\)`,
  'giu',
)

/** The engine leaves this to Excel, and with it the whole formula around it: `IFERROR` would make
 *  a value of the `#NAME?` that it has for a name it does not know. */
const NOT_COMPUTED = 'AGGREGATE(0,0,1)'

// IronCalc accepts only references as names. What a name calculates goes into the calculation
// copy instead, where it means the same there; a formula with any other name is not computed.
// So do the cells that two references share, and the areas of a union for AREAS.
export function namedFormulas(
  sheets: readonly string[],
  names: { name: string; formula: string; sheetIndex?: number | undefined }[],
) {
  const definitions = new Map<string, string>()
  /** the cells of a name that are the same ones in every cell, else '' */
  const cells = new Map<string, string>()
  for (const { name, formula, sheetIndex } of names) {
    if (name.startsWith('_xlnm.')) continue
    const scope = sheetIndex === undefined ? '' : sheets[sheetIndex]
    const body = formula.replace(/^=/, '')
    const range = scanSheetRanges(body)[0]
    const reference = range?.first.address && range.start === 0 && range.end === body.length
    const ends = [range?.first, range?.second].flatMap((end) => end?.address.split(':') ?? [])
    cells.set((scope + '!' + name).toLowerCase(), reference && ends.every(isFixed) ? body : '')
    const value = reference ? '' : readsAlikeAnywhere(body) ? `(${body})` : NOT_COMPUTED
    definitions.set((scope + '!' + name).toLowerCase(), value)
  }
  const find = (from: Map<string, string>, name: string, sheet: string) =>
    from.get(`${sheet}!${name}`.toLowerCase()) ?? from.get(`!${name}`.toLowerCase())
  const written = (name: string, sheet: string) => find(definitions, name, sheet)
  return (given: string, home: string) => {
    const formula = withoutReferenceOperators(given, (left, right) => {
      // which may name something else there
      if (LET_OR_LAMBDA.test(given)) return undefined
      const [a, b] = [left, right].map((side) => find(cells, side, home) ?? side)
      return sharedCells(a!, b!, { home })
    })
    if (!definitions.size) return formula
    // a name that LET or LAMBDA gives too means one thing here and another there
    if (variablesOf(formula).some(({ names }) => [...names].some((name) => written(name, home))))
      return NOT_COMPUTED
    return editSheetReferences(
      formula,
      ({ name, qualifier, external, end }) => {
        if (!name || external || /^\s*\(/.test(formula.slice(end))) return
        return written(name, qualifier?.first ?? home) || undefined
      },
      true,
    )
  }
}
