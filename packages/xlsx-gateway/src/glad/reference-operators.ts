// SPDX-License-Identifier: Apache-2.0
// Excel's operators between references that neither formula engine reads: a space for the cells two
// references share, a comma in brackets for several areas. The engines get the formula with their
// result in place; the person and the file keep the text (docs/spec/editors/spreadsheet.md,
// Reference operators).
import { columnIndex, columnLabel } from '../domain/cell-address'
import { sameSheetName, scanSheetRanges } from './sheet-references'

export const NAME = String.raw`[\p{L}_\\][\p{L}\p{N}_.]*`
export const CELL = String.raw`\$?[A-Za-z]{1,3}\$?\d+`
export const REF = String.raw`${CELL}(?::${CELL})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+`
/// Functions whose result is a reference, so they may stand in a union; CROSS.REF is Sheets' own.
const REFERENCE_FUNCTIONS = /^(?:INDEX|OFFSET|INDIRECT|IF|IFS|CHOOSE|SWITCH|XLOOKUP|CROSS\.REF)\(/i
const REFERENCE_PART = new RegExp(
  String.raw`^(?:(?:'(?:[^']|'')+'|${NAME})!)?\$?(?:${REF})$|^${NAME}$`,
  'iu',
)

/// The index past the bracket that closes the one at `open`; strings and quoted names skipped.
export function closing(formula: string, open: number): number {
  let depth = 0
  for (let index = open; index < formula.length; index += 1) {
    const character = formula[index]
    if (character === '"' || character === "'") {
      const end = formula.indexOf(character, index + 1)
      if (end === -1) return -1
      index = end
    } else if (character === '(') depth += 1
    else if (character === ')' && --depth === 0) return index + 1
  }
  return -1
}

/// The parts of `text` between its top-level commas.
export function topLevelParts(text: string): string[] {
  const parts: string[] = []
  let start = 0
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (character === '(') index = closing(text, index) - 1
    else if (character === '"' || character === "'") index = text.indexOf(character, index + 1)
    else if (character === ',') {
      parts.push(text.slice(start, index))
      start = index + 1
    }
    if (index < 0) return [text]
  }
  parts.push(text.slice(start))
  return parts
}

/// A union's references, nested unions flattened; null when a part is not a reference.
export function unionParts(argument: string): string[] | null {
  const text = argument.trim()
  if (!text.startsWith('(') || closing(text, 0) !== text.length) return null
  const parts = topLevelParts(text.slice(1, -1)).map((part) => part.trim())
  const flat: string[] = []
  for (const part of parts) {
    const nested = unionParts(part)
    if (nested) flat.push(...nested)
    else if (
      REFERENCE_PART.test(part) ||
      (REFERENCE_FUNCTIONS.test(part) && closing(part, part.indexOf('(')) === part.length)
    )
      flat.push(part)
    else return null
  }
  return flat
}

type End = readonly [index: number, fixed: boolean]
/** The lines of a reference in one direction; null for all of them, as the rows of `B:B`. */
type Lines = readonly [first: End, last: End] | null
interface Cells {
  readonly sheet: string | undefined
  readonly qualifier: string
  readonly rows: Lines
  readonly columns: Lines
}

/** The cells a reference written out names, brackets around it or not. */
function cellsOf(text: string): Cells | undefined {
  let plain = text
  while (plain.startsWith('(') && closing(plain, 0) === plain.length)
    plain = plain.slice(1, -1).trim()
  const [range] = scanSheetRanges(plain)
  if (!range || range.start !== 0 || range.end !== plain.length) return undefined
  const { first, second } = range
  if (!first.address || first.qualifier?.last !== undefined) return undefined
  const ends = [...first.address.split(':'), ...(second ? [second.address] : [])]
  const lines = (part: RegExp, read: (text: string) => number): Lines => {
    const [from, to = from] = ends.flatMap((end): End[] => {
      const [, fixed, name] = part.exec(end) ?? []
      return name ? [[read(name), fixed === '$']] : []
    })
    return from && to ? (from[0] <= to[0] ? [from, to] : [to, from]) : null
  }
  return {
    sheet: first.qualifier?.first,
    qualifier: first.qualifier ? `${first.qualifier.text}!` : '',
    rows: lines(/(\$?)(\d+)$/, Number),
    columns: lines(/^(\$?)([A-Za-z]+)/, columnIndex),
  }
}

/** The lines both have, 'none', or undefined where that depends on the cell the formula is filled
 *  into: a fixed end beside one that moves. */
function sharedLines(a: Lines, b: Lines, moves: boolean): Lines | 'none' | undefined {
  if (!a || !b) return a ?? b
  if (moves && new Set([...a, ...b].map(([, fixed]) => fixed)).size > 1) return undefined
  const first = a[0][0] >= b[0][0] ? a[0] : b[0]
  const last = a[1][0] <= b[1][0] ? a[1] : b[1]
  return first[0] > last[0] ? 'none' : [first, last]
}

const NO_CELLS = '#NULL!'

/** The cells `left` and `right` share, as a reference; undefined when the text does not tell.
 *  `home`: the formula's own sheet. `moves`: the result is read for other cells too, as a filled
 *  formula is. */
export function sharedCells(
  left: string,
  right: string,
  { home, moves = false }: { home?: string | undefined; moves?: boolean } = {},
): string | undefined {
  if (left === NO_CELLS) return left
  const [a, b] = [cellsOf(left), cellsOf(right)]
  if (!a || !b) return undefined
  const [onA, onB] = [a.sheet ?? home, b.sheet ?? home]
  if (onA !== onB && (onA === undefined || onB === undefined || !sameSheetName(onA, onB)))
    return undefined
  const rows = sharedLines(a.rows, b.rows, moves)
  const columns = sharedLines(a.columns, b.columns, moves)
  if (rows === undefined || columns === undefined) return undefined
  if (rows === 'none' || columns === 'none') return NO_CELLS
  const end = (at: 0 | 1) =>
    (columns ? `${columns[at][1] ? '$' : ''}${columnLabel(columns[at][0])}` : '') +
    (rows ? `${rows[at][1] ? '$' : ''}${rows[at][0]}` : '')
  const [from, to] = [end(0), end(1)]
  return (a.qualifier || b.qualifier) + (from === to && rows && columns ? from : `${from}:${to}`)
}

const SPACE_BETWEEN = /[\p{L}\p{N}_.\])#][ \t\r\n]+[\p{L}\p{N}_$'([\\]/u

/** Whether a space stands between what may be two references, outside texts and quoted names. */
export const mayCross = (formula: string): boolean =>
  SPACE_BETWEEN.test(formula) &&
  SPACE_BETWEEN.test(
    formula.replace(/"[^"]*"|'[^']*'|\[[^[\]]*\]/g, (text) => text[0]! + text.at(-1)!),
  )

const SPACES = /[ \t\r\n]+/y
/** A reference, a name, a number, an error or the name of a function, with a table's brackets. */
const WORD =
  /(?:'(?:[^']|'')*'!|\[(?:'[\s\S]|[^[\]']|\[(?:'[\s\S]|[^[\]'])*\])*\]|#(?:N\/A|DIV\/0!|[A-Z_]+[!?]?)?|[\p{L}\p{M}\p{N}_.\\$?!])+/uy
const CONSTANT = /^(?:[\d.]+(?:E\d*)?|TRUE|FALSE)$/i

/**
 * The formula with `cross`'s text for each two references with a space between them, and with
 * `AREAS((A1,B2))` as the sum of its parts. Spaces that say nothing stay as they are, and so does
 * all of a formula where `cross` has no answer.
 */
export function withoutReferenceOperators(
  formula: string,
  cross: (left: string, right: string) => string | undefined,
): string {
  if (!mayCross(formula) && !/AREAS\s*\(/i.test(formula)) return formula
  let at = 0
  let isRead = true
  const take = (pattern: RegExp): string => {
    pattern.lastIndex = at
    const found = pattern.exec(formula)?.[0] ?? ''
    at += found.length
    return found
  }

  /** What stands at `at` and may be a reference; '' for anything else. */
  const operand = (): string => {
    let text = take(WORD)
    if (CONSTANT.test(text)) return text
    // Excel takes `SUM (A1)` for a call
    const isCall = /^[\p{L}_\\][\p{L}\p{N}_.\\]*$/u.test(text) && !cellsOf(text)
    if (isCall) text += take(/[ \t\r\n]+(?=\()/y)
    while (formula[at] === '(') {
      at += 1
      const inner = `(${list(true)})`
      const parts = /^AREAS\s*$/i.test(text) ? unionParts(inner.slice(1, -1)) : null
      text =
        parts && parts.length > 1
          ? `(${parts.map((part) => `AREAS(${part})`).join('+')})`
          : text + inner
    }
    return text
  }
  /** One operand with the ranges its colons make, spaces beside them included. */
  const range = (): string => {
    let text = operand()
    for (;;) {
      const back = at
      const colon = text && take(/[ \t\r\n]*:[ \t\r\n]*/y)
      const end = colon && operand()
      if (!end) {
        at = back
        return text
      }
      text += colon + end
    }
  }
  /** Up to the bracket that closes, or the end. */
  function list(isInBrackets: boolean): string {
    let out = ''
    while (at < formula.length) {
      if (formula[at] === ')') {
        if (!isInBrackets) break
        at += 1
        return out
      }
      let left = range()
      if (!left) {
        out += take(/"[^"]*"?|\{(?:"[^"]*"|[^}"])*\}?/y) || formula[at++]!
        continue
      }
      for (;;) {
        const back = at
        const right = take(SPACES) && !CONSTANT.test(left) && range()
        if (!right || CONSTANT.test(right)) {
          at = back
          break
        }
        const shared = cross(left, right)
        if (shared === undefined) isRead = false
        left = shared ?? left
      }
      out += left
    }
    // a bracket too few or too many
    if (isInBrackets || at < formula.length) isRead = false
    return out
  }

  const text = list(false)
  return isRead ? text : formula
}
