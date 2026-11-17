// SPDX-License-Identifier: Apache-2.0
/**
 * Interactive slides, the evaluator side (docs/spec/editors/presentation.md, Interactive
 * slides): a result's value over the inputs, the stored texts kept in step, and what the
 * HTML export carries. Loaded only for a document with a result (`./load`).
 */
import { produce } from 'immer'
import {
  checkTree,
  evaluateTree,
  ExpressionError,
  parseExpression,
  type Expr,
} from '@gladoffice/platform/expression'
import type { ArtboardDocument, CanvasElement, TextCalc } from '../types'
import {
  CALC_FUNCTIONS,
  inputValues,
  isResult,
  numberInputs,
  resultText,
} from './model'

export { ExpressionError, type Expr }

const trees = new Map<string, Expr | ExpressionError>()

/** the formula parsed, or its syntax error (cached: every render asks again) */
function parsed(formula: string): Expr | ExpressionError {
  let tree = trees.get(formula)
  if (!tree) {
    try {
      tree = parseExpression(formula)
    } catch (e) {
      if (!(e instanceof ExpressionError)) throw e
      tree = e
    }
    if (trees.size > 500) trees.clear()
    trees.set(formula, tree)
  }
  return tree
}

/**
 * The formula checked against the input names: its tree, or the problem (empty, syntax,
 * unknown name or function, argument count).
 */
export function checkFormula(formula: string, names: Iterable<string>): Expr | ExpressionError {
  const tree = parsed(formula.trim() === '' ? '' : formula)
  if (tree instanceof ExpressionError) return tree
  return checkTree(tree, new Set(names), CALC_FUNCTIONS) ?? tree
}

export interface CalcOutcome {
  /** the value, when finite */
  value?: number
  error?: ExpressionError
}

/** a result's value over `values` (input name → number) */
export function calcValue(calc: TextCalc, values: Readonly<Record<string, number>>): CalcOutcome {
  const tree = checkFormula(calc.formula, Object.keys(values))
  if (tree instanceof ExpressionError) return { error: tree }
  const value = evaluateTree(tree, values)
  if (!Number.isFinite(value))
    return { error: new ExpressionError(`the value is not finite (${value})`, 'not-finite') }
  return { value }
}

/** what a result shows over `values` */
export const calcText = (calc: TextCalc, values: Readonly<Record<string, number>>): string =>
  resultText(calc, calcValue(calc, values).value)

/** a result's problem over the document's defaults, or undefined (the toolbar's message) */
export function formulaProblem(
  doc: Pick<ArtboardDocument, 'pages'>,
  calc: TextCalc,
): ExpressionError | undefined {
  return calcValue(calc, inputValues(doc)).error
}

/**
 * The document with every result's `text` equal to its value over the defaults (and no
 * runs: a result is one style); the same document when nothing changes.
 */
export function syncResults(doc: ArtboardDocument): ArtboardDocument {
  const values = inputValues(doc)
  const stale = (el: CanvasElement): boolean =>
    isResult(el)
      ? el.text !== calcText(el.calc, values) || el.paragraphs !== undefined
      : el.type === 'group' && el.children.some(stale)
  if (!doc.pages.some((page) => page.elements.some(stale))) return doc
  const fix = (el: CanvasElement) => {
    if (isResult(el)) {
      el.text = calcText(el.calc, values)
      delete el.paragraphs
    } else if (el.type === 'group') el.children.forEach(fix)
  }
  return produce(doc, (draft) => {
    for (const page of draft.pages) page.elements.forEach(fix)
  })
}

/**
 * What an exported result carries for the HTML export's walker (`data-calc`): the parsed
 * formula, its format and the defaults of the names it uses (so a page computes without
 * the inputs of other pages). Null when the formula has a problem: the box keeps its dash.
 */
export interface CalcPayload {
  /** the formula's tree */
  f: Expr
  /** decimals, prefix, suffix */
  d: number
  p: string
  s: string
  /** every input name's default value */
  v: Record<string, number>
}

export function calcPayload(
  doc: Pick<ArtboardDocument, 'pages'>,
  calc: TextCalc,
): CalcPayload | null {
  const values = inputValues(doc)
  const tree = checkFormula(calc.formula, Object.keys(values))
  if (tree instanceof ExpressionError) return null
  const used = new Set<string>()
  const visit = (e: Expr) => {
    if (e.t === 'name') used.add(e.n)
    else if (e.t === 'neg') visit(e.e)
    else if (e.t === 'bin') (visit(e.a), visit(e.b))
    else if (e.t === 'call') e.args.forEach(visit)
  }
  visit(tree)
  const v: Record<string, number> = {}
  for (const input of numberInputs(doc))
    if (used.has(input.fieldName)) v[input.fieldName] = values[input.fieldName]!
  // a constant (pi) has no input: the walker reads it from here as well
  for (const name of used) if (!(name in v)) v[name] = Math.PI
  return { f: tree, d: calc.decimals, p: calc.prefix, s: calc.suffix, v }
}
