// SPDX-License-Identifier: Apache-2.0
// Formula text: shared formulas expanded (a copy shifts relative references), near references
// written relative to the formula's own row (`E@`, `E@-1`, `@-1:@+1`) and back, and whether a
// formula refers to a sheet's rows by number (for layout marks). A small tokenizer: strings,
// sheet prefixes and structured references are skipped, function names are protected.
import { colLetters, colNumber } from './a1'

/** a reference within this many rows of the formula's own row is written relative */
const NEAR = 8

const STR = `"(?:[^"]|"")*"`
const SHEET_NAME = `(?:'(?:[^']|'')+'|[A-Za-z0-9_.\\u0080-\\uffff]+)`
const SHEET = `${SHEET_NAME}!`
const STRUCT = `\\[[^\\]]*\\](?:\\[[^\\]]*\\])*`
const AFTER = `(?![A-Za-z0-9_(.!])`
const COLRANGE = `(?<![A-Za-z0-9_.])\\$?[A-Za-z]{1,3}:\\$?[A-Za-z]{1,3}${AFTER}`
const ROWRANGE = `(?<![A-Za-z0-9_.$@])\\$?\\d+:\\$?\\d+${AFTER}`
const CELL = `(?<![A-Za-z0-9_.])(?<cd>\\$?)(?<cl>[A-Za-z]{1,3})(?<rd>\\$?)(?<rw>\\d+)${AFTER}`
/** a reference qualified with a sheet: the whole of it, so its rows are never made relative */
const SHEETREF = `${SHEET}(?:\\$?[A-Za-z]{1,3}\\$?\\d+(?::\\$?[A-Za-z]{1,3}\\$?\\d+)?|\\$?\\d+:\\$?\\d+|\\$?[A-Za-z]{1,3}:\\$?[A-Za-z]{1,3})${AFTER}`

const SHIFT = new RegExp(
  `(?<str>${STR})|(?<sheet>${SHEET})|(?<struct>${STRUCT})|(?<colrange>${COLRANGE})|(?<rowrange>${ROWRANGE})|(?<cell>${CELL})`,
  'g',
)

const groups = (args: unknown[]) => args[args.length - 1] as Record<string, string | undefined>

/** Excel's last column is XFD: `YTD1` past it is a defined name, never a cell */
const MAX_COL = 16384
const pastLastCol = (letters: string) => colNumber(letters.toUpperCase()) > MAX_COL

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

const ENC = new RegExp(
  `(?<str>${STR})|(?<sheetref>${SHEETREF})|(?<sheet>${SHEET})|(?<struct>${STRUCT})|(?<colrange>${COLRANGE})|(?<rowrange>${ROWRANGE})|(?<cell>${CELL})`,
  'g',
)
const REL_ROW = `(?:\\$?\\d+|@(?:[+-]\\d+)?)`
const DEC = new RegExp(
  `(?<str>${STR})|(?<sheetref>${SHEETREF})|(?<sheet>${SHEET})|(?<struct>${STRUCT})|(?<rowrange>(?<![A-Za-z0-9_.$@])${REL_ROW}:${REL_ROW}${AFTER})|(?<cell>(?<![A-Za-z0-9_.])(?<cc>\\$?[A-Za-z]{1,3})@(?<off>[+-]\\d+)?${AFTER})`,
  'g',
)

/**
 * A1 formula text -> row-relative text for near references: the formula's own row is `E@`,
 * the row above `E@-1`; far rows, `$` rows and references qualified with a sheet keep their
 * A1 text. Inserting a row next to a formula, or inside the range it sums, then leaves the
 * stored text unchanged.
 */
function toRelative(text: string, row: number): string {
  const one = (tok: string) => {
    if (tok.startsWith('$')) return tok
    const d = Number(tok) - row
    return Math.abs(d) <= NEAR ? '@' + (d === 0 ? '' : d > 0 ? `+${d}` : String(d)) : tok
  }
  return text.replace(ENC, (m, ...args) => {
    const g = groups(args)
    if (g.rowrange !== undefined) {
      const [a, b] = m.split(':') as [string, string]
      return one(a) + ':' + one(b)
    }
    if (g.cell === undefined) return m
    const { cd = '', cl = '', rd = '', rw = '' } = g
    return rd || pastLastCol(cl) ? m : cd + cl + one(rw)
  })
}

/** Row-relative text -> A1 text at `row`. */
export function fromRelative(text: string, row: number): string {
  const one = (tok: string) =>
    tok.startsWith('@') ? String(row + (tok.length > 1 ? Number(tok.slice(1)) : 0)) : tok
  return text.replace(DEC, (m, ...args) => {
    const g = groups(args)
    if (g.rowrange !== undefined) {
      const [a, b] = m.split(':') as [string, string]
      return one(a) + ':' + one(b)
    }
    if (g.cell === undefined) return m
    const { cc, off } = g
    return cc + String(row + (off ? Number(off) : 0))
  })
}

/** The stored text of a formula at `row`: relative when decoding gives the text back. */
export function encodeFormula(text: string, row: number): { text: string; abs: boolean } {
  const rel = toRelative(text, row)
  return fromRelative(rel, row) === text ? { text: rel, abs: false } : { text, abs: true }
}

const sheetPrefix = (name: string): string =>
  `(?:'${name.replace(/'/g, "''").replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'|(?<![A-Za-z0-9_.'])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})!`
const ROWFUL = `(?:\\$?[A-Za-z]{1,3}\\$?\\d+|\\$?\\d+:)`
const STRINGS = new RegExp(STR, 'g')

/** Does a formula (stored text) on sheet `own` refer to rows of sheet `target` by number? */
export function refersToRows(text: string, own: string, target: string): boolean {
  // `YTD1` past XFD is a name, never a row
  const t = text.replace(STRINGS, '""').replace(NAME_PAST_XFD, '_')
  if (new RegExp(sheetPrefix(target) + ROWFUL, 'i').test(t)) return true
  if (own.toLowerCase() !== target.toLowerCase()) return false
  // on its own sheet: any unqualified row number that is not `@`-relative, and a near row
  // other than its own (`E@-5`): a row the other branch inserts between them moves one of the
  // two, and a clean merge leaves the formula a row off
  const local = t.replace(new RegExp(SHEETREF, 'g'), '').replace(new RegExp(STRUCT, 'g'), '')
  return new RegExp(
    `(?<![A-Za-z0-9_.@])\\$?[A-Za-z]{1,3}\\$?\\d+${AFTER}|${ROWRANGE}|@[+-]\\d`,
  ).test(local)
}

const NAME_PAST_XFD =
  /(?<![A-Za-z0-9_.$])\$?(?:X[F-Z][E-Z]|X[G-Z][A-Z]|[YZ][A-Z]{2})\$?\d+(?![A-Za-z0-9_(.])/gi

/** Does a defined name's or an XML line's text point into rows of sheet `target`? */
export const pointsInto = (text: string, target: string): boolean =>
  new RegExp(sheetPrefix(target) + ROWFUL, 'i').test(text.replace(STRINGS, '""'))
