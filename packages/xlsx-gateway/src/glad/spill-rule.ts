// SPDX-License-Identifier: Apache-2.0
// Whether a formula may return more than one cell, as Excel decides it when it reads one without the dynamic-array mark.
import { columnIndex } from '../domain/cell-address'
import {
  type FormulaCall,
  isNameCharacter,
  quotedEnd,
  functionCalls,
  SPILL_FUNCTIONS,
} from '../gateway/future-functions'

/// Functions that spill only when an argument is a range or an array (Excel 2024's regular
/// expressions); a single value gives a single result.
export const ELEMENT_WISE_FUNCTIONS = new Set(['REGEXEXTRACT', 'REGEXREPLACE', 'REGEXTEST'])

/// The call's top-level arguments as written, string literals and quoted sheet names
/// blanked (`""`, `''`).
function callArguments(formula: string, call: FormulaCall): string[] {
  const args: string[] = []
  let current = ''
  let depth = 0
  let cursor = formula.indexOf('(', call.end)
  while (cursor >= 0 && cursor < formula.length) {
    const character = formula[cursor]!
    if (character === '"' || character === "'") {
      const end = quotedEnd(formula, cursor)
      current += character + character
      cursor = end
      continue
    }
    if (character === '(' || character === '{') {
      if (depth++ > 0) current += character
    } else if (character === ')' || character === '}') {
      if (--depth === 0) {
        args.push(current)
        return args
      }
      current += character
    } else if (character === ',' && depth === 1) {
      args.push(current)
      current = ''
    } else current += character
    cursor += 1
  }
  args.push(current)
  return args
}

const ERROR_LITERAL =
  /#(?:NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A|GETTING_DATA|SPILL!|CALC!|FIELD!|BLOCKED!|CONNECT!|BUSY!|UNKNOWN!)/gi

const CELL = /^\$?[A-Za-z]{1,3}\$?\d+$/

const SPILL_REFERENCE = /[\p{L}\p{N}_$)]#/u

const NAME = /[\p{L}_\\$][\p{L}\p{N}_.$]*/gu

/// Functions that return one value whatever their arguments (an aggregate, a count, a join).
const SCALAR_FUNCTIONS = new Set([
  'AND',
  'AVERAGE',
  'AVERAGEA',
  'COLUMNS',
  'CONCAT',
  'COUNT',
  'COUNTA',
  'COUNTBLANK',
  'MAX',
  'MAXA',
  'MEDIAN',
  'MIN',
  'MINA',
  'NOW',
  'OR',
  'PI',
  'PRODUCT',
  'RAND',
  'ROWS',
  'STDEV',
  'STDEV.P',
  'STDEV.S',
  'SUM',
  'SUMPRODUCT',
  'SUMSQ',
  'TEXTJOIN',
  'TODAY',
  'VAR',
  'VAR.P',
  'VAR.S',
  'XOR',
])

/// Functions that answer element by element, or return one of their arguments: one value for
/// single values, an array when an argument is a range or an array (`UPPER(A1:A2)`,
/// `IF(B1,A1:A2,0)`).
const LIFTED_FUNCTIONS = new Set([
  ...ELEMENT_WISE_FUNCTIONS,
  'ABS',
  'CHOOSE',
  'IF',
  'IFERROR',
  'IFNA',
  'IFS',
  'SWITCH',
  'CLEAN',
  'CODE',
  'EXACT',
  'INT',
  'LEFT',
  'LEN',
  'LOWER',
  'MID',
  'N',
  'NOT',
  'PROPER',
  'REPT',
  'RIGHT',
  'ROUND',
  'ROUNDDOWN',
  'ROUNDUP',
  'SUBSTITUTE',
  'T',
  'TEXT',
  'TRIM',
  'UPPER',
  'VALUE',
])

/// The index after the call's last argument list: `LAMBDA(…)(…)` has two.
function callEnd(formula: string, call: FormulaCall): number {
  let depth = 0
  let cursor = formula.indexOf('(', call.end)
  while (cursor >= 0 && cursor < formula.length) {
    const character = formula[cursor]!
    if (character === '"' || character === "'") {
      cursor = quotedEnd(formula, cursor)
      continue
    }
    if (character === '(') depth += 1
    else if (character === ')' && --depth === 0 && formula[cursor + 1] !== '(') return cursor + 1
    cursor += 1
  }
  return formula.length
}

/// True when a call's result may be a range or an array: a function that always returns one
/// value is not; an element-wise one is when one of its arguments is; any other (OFFSET,
/// INDIRECT, INDEX, IF, a dynamic-array function, a function of the workbook's own) may be.
function callMayBeArray(formula: string, call: FormulaCall): boolean {
  const name = call.name.toUpperCase()
  // TEXTJOIN's ignore_empty takes one value: an array there lifts the call (its delimiter
  // may be a list Excel cycles through, `TEXTJOIN(A1:B1,…)`, still one value)
  if (name === 'TEXTJOIN') {
    const ignoreEmpty = callArguments(formula, call)[1]
    return ignoreEmpty !== undefined && mayBeArray(ignoreEmpty)
  }
  if (SCALAR_FUNCTIONS.has(name)) return false
  if (!LIFTED_FUNCTIONS.has(name)) return true
  const args = callArguments(formula, call)
  return args.some(mayBeArray) || (name === 'REGEXEXTRACT' && extractsSeveral(args))
}

/// True when an argument may be a range or an array: a call that may return one
/// (callMayBeArray), a range (`:`), an array constant (`{`), a spill reference (`A1#`), or a
/// bare name, which a LET or the workbook may bind to a range (Excel spills then; a single
/// value spills as one cell).
export function mayBeArray(arg: string): boolean {
  const written = arg.replace(ERROR_LITERAL, '0')
  // each top-level call is read by what it returns, then stands as a single value
  let text = ''
  let cursor = 0
  for (const call of functionCalls(written)) {
    if (call.start < cursor) continue // inside a call already read
    if (callMayBeArray(written, call)) return true
    text += `${written.slice(cursor, call.start)}0`
    cursor = callEnd(written, call)
  }
  text += written.slice(cursor)
  if (text.includes(':') || text.includes('{') || SPILL_REFERENCE.test(text)) return true
  for (const match of text.matchAll(NAME)) {
    const name = match[0]
    const before = text[match.index - 1] ?? ''
    const after = text.slice(match.index + name.length).trimStart()[0] ?? ''
    if (/[\p{N}.!]/u.test(before) || after === '!') continue // a number, a sheet name
    if (after === '(') {
      if (/^(?:_xlfn\.)?ANCHORARRAY$/i.test(name)) return true
      continue
    }
    if (CELL.test(name) || /^(?:TRUE|FALSE)$/i.test(name)) continue
    return true
  }
  return false
}

/// True when a formula that is not marked as a dynamic array surely fills more cells than its own:
/// a range or an array constant is calculated with outside every function that may take it whole
/// (`B2:B5*2`, `ROUND(B2:B5,1)`). Only what the text tells for sure: not a name, a table's column
/// or an unknown function's result, nor an `@`, which asks for one value.
export function fillsUnmarked(formula: string): boolean {
  const body = `(${formula.replace(/^=/, '')})`
  const [blanked = ''] = callArguments(body, { start: 0, end: 0, name: '', marked: false })
  return !spillsDynamicArray(formula) && isSurelyArray(blanked)
}

const REFERENCE =
  /(?:(?:'(?:[^']|'')*'|[\p{L}_][\p{L}\p{N}_.]*)!)?\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?/giu

/** The rows and columns that the result of a formula surely has: of one that calculates with ranges,
 *  cells, numbers and texts and nothing else (`B2:B5*2`). null for every other, and for one cell. */
export function sureExtent(formula: string): { rows: number; columns: number } | null {
  let [rows, columns] = [1, 1]
  const rest = formula
    .replace(/^=/, '')
    .replace(/"(?:[^"]|"")*"/g, '0')
    .replace(REFERENCE, (_, from: string, first: string, to = from, last = first) => {
      rows = Math.max(rows, Math.abs(+last - +first) + 1)
      columns = Math.max(columns, Math.abs(columnIndex(to) - columnIndex(from)) + 1)
      return '0'
    })
  // a space between two of them takes what they share
  const isPlain = /^[\d.\s()+\-*/^&=<>%]+$/.test(rest) && !/[\d)]\s+[\d(]/.test(rest)
  return isPlain && rows * columns > 1 ? { rows, columns } : null
}

function isSurelyArray(arg: string): boolean {
  let text = ''
  let cursor = 0
  for (const call of functionCalls(arg)) {
    if (call.start < cursor) continue // inside a call already read
    text += `${arg.slice(cursor, call.start)}0`
    cursor = callEnd(arg, call)
    const name = call.name.toUpperCase()
    const lifted = name === 'TRANSPOSE' || (LIFTED_FUNCTIONS.has(name) && !/^[NT]$/.test(name))
    if (lifted && arg[call.start - 1] !== '@' && callArguments(arg, call).some(isSurelyArray))
      return true
  }
  text += arg.slice(cursor)
  // a table reference's own colon and `@` stand in brackets
  while (/\[[^[\]]*\]/.test(text)) text = text.replace(/\[[^[\]]*\]/g, '')
  // `A1:A1` is one cell, and so may be what two ranges share (`A1:C1 B1:B9`)
  text = text.replace(/\$/g, '').replace(/\b([A-Z]{1,3}\d+):\1\b/gi, '0')
  if (/[\p{L}\p{N}_)]\s+[\p{L}\p{N}_('\\]/u.test(text)) return false
  return /[:{]/.test(text) && !text.includes('@')
}

/// REGEXEXTRACT's return_mode other than 0: every match (1) or the capture groups (2).
export function extractsSeveral(args: readonly string[]): boolean {
  const mode = args[2]?.trim()
  return mode !== undefined && mode !== '' && mode !== '0'
}

/// True when a spill reference (`F2#`, `Sheet1!F2#`) stands outside every
/// function call, so the formula's own result spills. Inside a call
/// (`ROWS(F2#)`) the function consumes the array. Error literals (`#N/A`),
/// strings, quoted sheet names and bracketed references are not spill
/// references.
export function returnsSpillReference(formula: string): boolean {
  const parens: boolean[] = [] // true for a call's parenthesis, false for a group
  let cursor = 0
  while (cursor < formula.length) {
    const character = formula[cursor]!
    if (character === '"' || character === "'") {
      cursor = quotedEnd(formula, cursor)
      continue
    }
    if (character === '[') {
      let depth = 0
      while (cursor < formula.length) {
        if (formula[cursor] === '[') depth += 1
        else if (formula[cursor] === ']' && --depth === 0) break
        cursor += 1
      }
      cursor += 1
      continue
    }
    if (character === '(') {
      parens.push(cursor > 0 && isNameCharacter(formula[cursor - 1]!))
    } else if (character === ')') {
      parens.pop()
    } else if (
      character === '#' &&
      cursor > 0 &&
      isNameCharacter(formula[cursor - 1]!) &&
      !parens.includes(true)
    ) {
      return true
    }
    cursor += 1
  }
  return false
}

export function spillsDynamicArray(formula: string): boolean {
  return (
    functionCalls(formula).some((call) => {
      const name = call.name.toUpperCase()
      if (!ELEMENT_WISE_FUNCTIONS.has(name)) return SPILL_FUNCTIONS.has(name)
      const args = callArguments(formula, call)
      return args.some(mayBeArray) || (name === 'REGEXEXTRACT' && extractsSeveral(args))
    }) || returnsSpillReference(formula)
  )
}
