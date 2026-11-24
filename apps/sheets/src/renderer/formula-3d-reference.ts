// SPDX-License-Identifier: Apache-2.0
/**
 * 3D references in live recalculation. Excel reads `SUM(Sheet1:Sheet4!C1)` as C1 on
 * every sheet from Sheet1 to Sheet4 in tab order; Univer's lexer has no 3D reference
 * and read only the first sheet. The engine's lexer service (the one evaluation and
 * dependency tracking go through) gets the formula with each 3D argument expanded to one
 * argument per sheet; the cell, the formula bar and the file keep the 3D form.
 */
import { IUniverInstanceService, UniverInstanceType, type Workbook } from '@univerjs/core'
import {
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
    return original.call(this, expanded, transformSuffix)
  }
  return {
    dispose() {
      lexer.treeBuilder = original
    },
  }
}
