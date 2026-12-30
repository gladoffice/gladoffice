// SPDX-License-Identifier: Apache-2.0
/**
 * 3D references in live recalculation. Excel reads `SUM(Sheet1:Sheet4!C1)` as C1 on
 * every sheet from Sheet1 to Sheet4 in tab order; Univer's lexer has no 3D reference
 * and read only the first sheet. The engine's lexer service (the one evaluation and
 * dependency tracking go through) gets the formula with each 3D argument expanded to one
 * argument per sheet; the cell, the formula bar and the file keep the 3D form. A union
 * argument (`SUM((B2:B3,C4:C5))`), which the lexer lacks too, reads as its parts the same way.
 */
import { IUniverInstanceService, UniverInstanceType, type Workbook } from '@univerjs/core'
import {
  deserializeRangeWithSheet,
  serializeRange,
  IFormulaCurrentConfigService,
  Lexer,
  needsQuoting,
  quoteSheetName,
} from '@univerjs/engine-formula'

import type { UniverRuntime } from './univer-state'

const NAME = String.raw`[\p{L}_\\][\p{L}\p{N}_.]*`
const CELL = String.raw`\$?[A-Za-z]{1,3}\$?\d+`
const REF = String.raw`${CELL}(?::${CELL})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+`
/// A string literal (kept as is), or `First:Last!ref` / `'First:Last'!ref`.
const PATTERN = new RegExp(
  String.raw`("(?:[^"]|"")*")|(?<![\p{L}\p{N}_.'$])(?:(${NAME}):(${NAME})|'((?:[^']|'')+)')!(${REF})(?![\p{L}\p{N}_.(!:])`,
  'gu',
)

/// Expands each 3D reference that is a whole function argument; anything else (a 3D
/// reference in an expression, an unknown sheet) is left for the engine to refuse.
export function expandSheetRangeReferences(formula: string, sheetNames: readonly string[]): string {
  const lower = sheetNames.map((name) => name.toLowerCase())
  return formula.replace(
    PATTERN,
    (match, literal, first, last, quoted: string | undefined, ref, offset: number) => {
      if (literal) return match
      const ends = quoted ? quoted.replaceAll("''", "'").split(':') : [first, last]
      if (ends.length !== 2) return match
      const [from, to] = ends.map((name: string) => lower.indexOf(name.toLowerCase()))
      if (from === undefined || to === undefined || from < 0 || to < 0) return match
      const before = formula.slice(0, offset).trimEnd().at(-1)
      const after = formula.slice(offset + match.length).trimStart()[0]
      if ((before !== '(' && before !== ',') || (after !== ')' && after !== ',')) return match
      return sheetNames
        .slice(Math.min(from, to), Math.max(from, to) + 1)
        .map((name) => `${needsQuoting(name) ? `'${quoteSheetName(name)}'` : name}!${ref}`)
        .join(',')
    },
  )
}

/// Functions that read every reference argument alike, so a union argument `(A1:A3,C5)` reads
/// as its parts (Excel's union operator, which Univer's lexer lacks).
const UNION_READERS = new Set(
  'SUM COUNT COUNTA AVERAGE AVERAGEA MIN MINA MAX MAXA PRODUCT SUMSQ MEDIAN MODE MODE.SNGL STDEV STDEV.S STDEV.P STDEVA STDEVP STDEVPA VAR VAR.S VAR.P VARA VARP VARPA AVEDEV DEVSQ GEOMEAN HARMEAN KURT SKEW'.split(
    ' ',
  ),
)
/// Functions whose result is a reference, so they may stand in a union.
const REFERENCE_FUNCTIONS = /^(?:INDEX|OFFSET|INDIRECT|IF|IFS|CHOOSE|SWITCH|XLOOKUP)\(/i
const REFERENCE_PART = new RegExp(
  String.raw`^(?:(?:'(?:[^']|'')+'|${NAME})!)?\$?(?:${REF})$|^${NAME}$`,
  'iu',
)

/// The index past the bracket that closes the one at `open`; strings and quoted names skipped.
function closing(formula: string, open: number): number {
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
function topLevelParts(text: string): string[] {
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
function unionParts(argument: string): string[] | null {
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

const cells = new RegExp(String.raw`^((?:'(?:[^']|'')+'|${NAME})!)?(${CELL}(?::${CELL})?)$`, 'iu')

/// The dependency tree must include even the cells past the written sum range.
function sizeFromCriteria(args: string[]) {
  const criteria = cells.exec(args[0]!.trim())
  const target = cells.exec(args[2]!.trim())
  if (!criteria || !target) return
  const area = deserializeRangeWithSheet(criteria[2]!).range
  // with its $, as Univer moves the parsed formula for the cells that share it
  const { range } = deserializeRangeWithSheet(target[2]!)
  const endRow = range.startRow + area.endRow - area.startRow
  const endColumn = range.startColumn + area.endColumn - area.startColumn
  if (endRow === range.endRow && endColumn === range.endColumn) return
  args[2] = (target[1] ?? '') + serializeRange({ ...range, endRow, endColumn })
}

/// `SUM((B2:B3,C4:C5))` reads as `SUM(B2:B3,C4:C5)`: a union argument of a function that reads
/// all its references alike becomes one argument per part. Anything else is left to the engine.
export function flattenUnionArguments(formula: string): string {
  if (!formula.includes('((') && !/,\s*\(|(?:SUM|AVERAGE)IF\(/i.test(formula)) return formula
  const call = /([A-Za-z][A-Za-z0-9.]*)\(/g
  let out = ''
  let copied = 0
  for (let match = call.exec(formula); match; match = call.exec(formula)) {
    const open = match.index + match[1]!.length
    if (open < copied) continue
    const before = formula.slice(copied, match.index)
    if ((before.match(/"/g)?.length ?? 0) % 2 === 1) continue
    const name = match[1]!.toUpperCase()
    const conditional = name === 'SUMIF' || name === 'AVERAGEIF'
    if (!conditional && !UNION_READERS.has(name)) continue
    const end = closing(formula, open)
    if (end === -1) continue
    const args = topLevelParts(formula.slice(open + 1, end - 1))
    if (conditional && args.length === 3) sizeFromCriteria(args)
    const flattened = args.map((arg) => {
      const parts = !conditional && unionParts(arg)
      return parts && parts.length > 1 ? parts.join(',') : flattenUnionArguments(arg)
    })
    out += formula.slice(copied, open + 1) + flattened.join(',') + ')'
    copied = end
    call.lastIndex = end
  }
  return out + formula.slice(copied)
}

export function installSheetRangeReferences(runtime: UniverRuntime): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const lexer = injector.get(Lexer)
  const config = injector.get(IFormulaCurrentConfigService)
  const instances = injector.get(IUniverInstanceService)
  const original = lexer.treeBuilder
  const sheetNames = (): string[] => {
    const workbook =
      instances.getUnit<Workbook>(config.getExecuteUnitId() ?? '') ??
      instances.getCurrentUnitOfType<Workbook>(UniverInstanceType.UNIVER_SHEET)
    return workbook?.getSheets().map((sheet) => sheet.getName()) ?? []
  }
  lexer.treeBuilder = function (formula: string, transformSuffix?: boolean) {
    const has3d = formula.includes('!') && formula.includes(':')
    const expanded = has3d ? expandSheetRangeReferences(formula, sheetNames()) : formula
    return original.call(this, flattenUnionArguments(expanded), transformSuffix)
  }
  return {
    dispose() {
      lexer.treeBuilder = original
    },
  }
}
