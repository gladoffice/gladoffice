// SPDX-License-Identifier: Apache-2.0
// A1 formula text copied to another cell: relative references move, `$` ones stay. A small
// tokenizer: strings, sheet prefixes and structured references are skipped, function names are
// protected. Shared by the .gladsheet codec and the hidden-data cleaner (a shared formula
// written out in each cell).

/** 1 -> A, 27 -> AA */
export function colLetters(n: number): string {
  let s = ''
  while (n > 0) {
    const r = (n - 1) % 26
    s = String.fromCharCode(65 + r) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

/** A -> 1, AA -> 27 (upper case letters) */
export function colNumber(s: string): number {
  let n = 0
  for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64
  return n
}

export const STR = `"(?:[^"]|"")*"`
/** what a name may hold: a CJK name ending in `A1` is a defined name, never the cell A1 after two letters */
const NAME_CHAR = `A-Za-z0-9_.\\u0080-\\uffff`
const BARE_SHEET = `[${NAME_CHAR}]+`
/**
 * one sheet or a 3-D range of them (`Q1:Q4!`, whose first end is no cell); never right after
 * a `!`, where `A1:Sheet1!` is a range's first cell and the second's sheet
 */
const SHEET_NAME = `(?:'(?:[^']|'')+'|(?<!!)${BARE_SHEET}:${BARE_SHEET}|${BARE_SHEET})`
export const SHEET = `${SHEET_NAME}!`
export const STRUCT = `\\[[^\\]]*\\](?:\\[[^\\]]*\\])*`
export const AFTER = `(?![${NAME_CHAR}(!])`
export const COLRANGE = `(?<![${NAME_CHAR}])\\$?[A-Za-z]{1,3}:\\$?[A-Za-z]{1,3}${AFTER}`
export const ROWRANGE = `(?<![${NAME_CHAR}$@])\\$?\\d+:\\$?\\d+${AFTER}`
export const CELL = `(?<![${NAME_CHAR}])(?<cd>\\$?)(?<cl>[A-Za-z]{1,3})(?<rd>\\$?)(?<rw>\\d+)${AFTER}`

const SHIFT = new RegExp(
  `(?<str>${STR})|(?<sheet>${SHEET})|(?<struct>${STRUCT})|(?<colrange>${COLRANGE})|(?<rowrange>${ROWRANGE})|(?<cell>${CELL})`,
  'g',
)

export const groups = (args: unknown[]) =>
  args[args.length - 1] as Record<string, string | undefined>

/** Excel's last column is XFD: `YTD1` past it is a defined name, never a cell */
const MAX_COL = 16384
export const pastLastCol = (letters: string) => colNumber(letters.toUpperCase()) > MAX_COL

const shiftCol = (tok: string, d: number): string => {
  if (tok.startsWith('$')) return tok
  const n = Math.max(1, colNumber(tok.toUpperCase()) + d)
  return tok === tok.toUpperCase() ? colLetters(n) : colLetters(n).toLowerCase()
}
const shiftRow = (tok: string, d: number): string =>
  tok.startsWith('$') ? tok : String(Number(tok) + d)

/** The formula as if it were copied by (dRow, dCol): relative references move, `$` ones stay. */
export function shiftFormula(text: string, dRow: number, dCol: number): string {
  return text.replace(SHIFT, (m, ...args) => {
    const g = groups(args)
    if (g.str !== undefined || g.sheet !== undefined || g.struct !== undefined) return m
    if (g.colrange !== undefined) {
      const [a, b] = m.split(':') as [string, string]
      return shiftCol(a, dCol) + ':' + shiftCol(b, dCol)
    }
    if (g.rowrange !== undefined) {
      const [a, b] = m.split(':') as [string, string]
      return shiftRow(a, dRow) + ':' + shiftRow(b, dRow)
    }
    const { cd = '', cl = '', rd = '', rw = '' } = g
    if (pastLastCol(cl)) return m
    const col = cd ? cd + cl : shiftCol(cl, dCol)
    return col + (rd ? rd + rw : String(Number(rw) + dRow))
  })
}

/** Apply `change` outside the formula's string literals. */
export const outsideStrings = (formula: string, change: (part: string) => string) =>
  formula
    .split(/("(?:[^"]|"")*")/)
    .map((part, i) => (i % 2 ? part : change(part)))
    .join('')

/** a table's old column names (lower case) to their new ones */
export type Renamed = { table: string; names: Map<string, string> }

/** The end of the bracket opened at `at`, past `'`-escaped characters; -1 when it never closes. */
function closing(s: string, at: number): number {
  let depth = 0
  for (let i = at; i < s.length; i++) {
    if (s[i] === "'") i++
    else if (s[i] === '[') depth++
    else if (s[i] === ']' && --depth === 0) return i
  }
  return -1
}

/** Structured references to the renamed columns (`Staff[Salary]`, `Staff[[#This Row],[Salary]]`). */
export function renameColumns(formula: string, { table, names }: Renamed): string {
  const escaped = table.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const swap = (name: string) => names.get(name.replace(/'(.)/g, '$1').toLowerCase()) ?? name
  return outsideStrings(formula, (part) => {
    const start = new RegExp(`(?<![\\w.À-￿])${escaped}\\[`, 'gi')
    let out = ''
    let from = 0
    for (let m; (m = start.exec(part));) {
      const open = m.index + m[0].length - 1
      const end = closing(part, open)
      if (end < 0) break
      const inner = part.slice(open + 1, end)
      const row = /^(?:\[#This Row\],|@)([^[].*)$/i.exec(inner)
      const renamed = row && names.get(row[1]!.toLowerCase())
      out +=
        part.slice(from, open + 1) +
        (renamed
          ? `[#This Row],[${renamed}]`
          : /^@?\[/.test(inner)
            ? inner.replace(/\[((?:'.|[^\]'])*)\]/g, (_, name: string) => `[${swap(name)}]`)
            : swap(inner)) +
        ']'
      from = start.lastIndex = end + 1
    }
    return out + part.slice(from)
  })
}
