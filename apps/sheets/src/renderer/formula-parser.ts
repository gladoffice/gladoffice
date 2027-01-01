// SPDX-License-Identifier: Apache-2.0
// What the engine itself makes of a formula, for who asks before it runs one
// (docs/spec/editors/spreadsheet.md, Held values).
import {
  AstTreeBuilder,
  FUNCTION_NAMES_MATH,
  IDefinedNamesService,
  IFormulaCurrentConfigService,
  IFunctionService,
  Lexer,
  LexerNode,
  type BaseAstNode,
} from '@univerjs/engine-formula'
import { mayCross } from '@gladoffice/xlsx-gateway/glad/reference-operators'
import type { UniverRuntime } from './univer-state'

/** The kinds of a node; Univer does not export them. */
export const NODE = {
  reference: 1,
  operator: 3,
  function: 4,
  parameter: 6,
  error: 7,
  root: 9,
  union: 10,
  prefix: 11,
  suffix: 12,
} as const

/** What the engine calls INDEX beside a colon (formula-excel-fixes.ts). */
export const INDEX_AS_RANGE_END = 'INDEX.END'
export const RELATIVE_NAME = 'NAME.REF'
/** The cells two references share, where the text does not tell them (crossing-references.ts). */
export const CROSSING = 'CROSS.REF'

/** Goes up when a name, a table, a sheet or a function comes, goes or changes: what was made of a
 *  formula before may be wrong then. */
let engineVersion = 0
export const engineChanged = () => void (engineVersion += 1)

/** The names of the file by their id in Univer: whether it has several definitions of one, on
 *  different sheets, where Univer has one. */
export const fileNames = new Map<string, boolean>()

let newFunctions = new Set<string>()
/** The functions that came since this was asked before. */
export function takeNewFunctions(): Set<string> {
  const taken = newFunctions
  newFunctions = new Set()
  return taken
}

interface FormulaParser {
  /** null for what the engine cannot read: everything, until it has its own functions */
  parse(formula: string): BaseAstNode | null
}

let parser: FormulaParser | null = null

/** undefined without an engine */
export const parseFormula = (formula: string): BaseAstNode | null | undefined =>
  parser?.parse(formula)

const CELLS =
  /"[^"]*"|'[^']*'|\[[^[\]]*\]|(?<![\p{L}\p{N}_.\\])\$?[A-Z]{1,2}\$?\d{1,6}(?![\p{L}\p{N}_.\\([!])/gu

/** `ask`'s answers, each kept until something the engine knows changes. Formulas that differ in the
 *  cells they name only (inside any grid) are one question; a column `Q1` of a table is no cell. */
export function byShape<Answer>(
  ask: (formula: string, tree: BaseAstNode | null | undefined) => Answer,
): (formula: string) => Answer {
  const answers = new Map<string, Answer>()
  let version = engineVersion
  return (formula) => {
    if (version !== engineVersion || answers.size > 20_000) answers.clear()
    version = engineVersion
    // whether two references share a cell is in the cells they name
    const shape = mayCross(formula)
      ? formula
      : formula.replace(CELLS, (text) => (/^["'[]/.test(text) ? text : 'A1'))
    const known = answers.get(shape)
    if (known !== undefined) return known
    const tree = parseFormula(formula)
    const answer = ask(formula, tree)
    if (tree !== undefined) answers.set(shape, answer)
    return answer
  }
}

/** The node and all below it. */
export function nodesOf(node: BaseAstNode): BaseAstNode[] {
  const nodes = [node]
  // no recursion: a sum of 2,000 cells is 2,000 levels deep
  for (const next of nodes) nodes.push(...next.getChildren())
  return nodes
}

export function installFormulaParser(runtime: UniverRuntime): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const functions = injector.get(IFunctionService)
  const { registerExecutors, unregisterExecutors } = functions
  functions.registerExecutors = function (...executors) {
    engineChanged()
    for (const { name } of executors) newFunctions.add(String(name))
    registerExecutors.apply(this, executors)
  }
  functions.unregisterExecutors = function (...names) {
    engineChanged()
    unregisterExecutors.apply(this, names)
  }
  const names = injector.get(IDefinedNamesService).update$.subscribe(engineChanged)
  parser = {
    parse(formula) {
      if (!functions.hasExecutor(FUNCTION_NAMES_MATH.SUM)) return null
      // Univer knows whose names it reads only while it calculates
      const unitId = runtime.univerAPI.getActiveWorkbook()?.getId()
      if (unitId) injector.get(IFormulaCurrentConfigService).setExecuteUnitId(unitId)
      const read = injector.get(Lexer).treeBuilder(formula)
      return read instanceof LexerNode ? (injector.get(AstTreeBuilder).parse(read) ?? null) : null
    },
  }
  return {
    dispose() {
      names.unsubscribe()
      Object.assign(functions, { registerExecutors, unregisterExecutors })
      parser = null
      engineChanged()
    },
  }
}
