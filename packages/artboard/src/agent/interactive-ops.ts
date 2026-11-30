// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import { calcText, formulaProblem } from '../calc/evaluate'
import {
  CALC_DASH,
  CALC_FUNCTIONS,
  freeInputName,
  hasResults,
  inputNameProblem,
  inputValues,
  isNumberInput,
  isResult,
  MAX_DECIMALS,
  numberInputs,
} from '../calc/model'
import type { ArtboardDocument, CanvasElement, FormControlElement, TextCalc } from '../types'
import { createFormControl } from '../utils/factory'
import { forEachElement } from '../utils/pages'
import {
  boxFields,
  element,
  elementId,
  locate,
  pageIndex,
  pageRef,
  type OpRecord,
} from './op-common'

/**
 * The interactive element ops of the design catalog (docs/spec/ai.md, Interactive
 * elements; editors/presentation.md, Interactive slides): number inputs and calculated
 * results. Loaded with the agent (agent/lazy.ts), so the evaluator is imported here.
 */

const box = {
  ...boxFields,
  id: z.string().optional().describe('name the new element yourself (unique)'),
}
const name = z.string().describe('a letter or _, then letters, digits or _; unique per document')
const INPUT_FIELDS = {
  label: z.string().max(200),
  value: z.number().describe('the default, in the input\'s own units, any'),
  step: z.number().positive().describe('the input\'s own units'),
  min: z.number().describe('the input\'s own units, any'),
  max: z.number().describe('the input\'s own units, any'),
}
const RESULT_FIELDS = {
  formula: z.string().max(200).describe('e.g. price * qty'),
  decimals: z.number().int().min(0).max(MAX_DECIMALS).describe('count of digits'),
  prefix: z.string().max(40),
  suffix: z.string().max(40),
}
const optional = <T extends Record<string, z.ZodType>>(fields: T) =>
  Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.optional()])) as {
    [K in keyof T]: z.ZodOptional<T[K]>
  }

export const INTERACTIVE_OP_SCHEMAS = {
  addNumberInput: z
    .object({
      op: z.literal('addNumberInput'),
      page: pageRef,
      name: name.optional().describe('default input1, input2, … (the first free one)'),
      ...optional(INPUT_FIELDS),
      ...box,
    })
    .describe(
      'Add a number input the audience types into during Present; formulas use its name. Returns the new id',
    ),
  addResult: z
    .object({
      op: z.literal('addResult'),
      page: pageRef,
      formula: RESULT_FIELDS.formula,
      decimals: RESULT_FIELDS.decimals.optional().describe('count of digits, default 2'),
      prefix: RESULT_FIELDS.prefix.optional(),
      suffix: RESULT_FIELDS.suffix.optional(),
      ...box,
    })
    .catchall(z.unknown())
    .describe(
      "Add a calculated result: a text box always showing its formula's value; also takes a text box's style fields (fontSize, color, align, …). Returns the new id",
    ),
  setInteractive: z
    .object({
      op: z.literal('setInteractive'),
      id: elementId,
      set: z
        .object({
          name,
          ...INPUT_FIELDS,
          min: INPUT_FIELDS.min.nullable(),
          max: INPUT_FIELDS.max.nullable(),
          ...RESULT_FIELDS,
        })
        .partial()
        .strict()
        .describe(
          'a number input: name, label, value, step, min, max (null removes a bound); a result: formula, decimals, prefix, suffix',
        ),
    })
    .describe('Edit a number input or a calculated result (its style: updateElement)'),
}

type Ops = {
  [K in keyof typeof INTERACTIVE_OP_SCHEMAS]: z.infer<(typeof INTERACTIVE_OP_SCHEMAS)[K]>
}

/** the guide lines after the element ops (`guide design elements`) */
export const INTERACTIVE_GUIDE = `  Number inputs and results (a calculator the audience types into): input names are per document, so a result on any page may use any input; a formula takes numbers, input names, + - * / %, ( ), < <= > >= == != (1 or 0) and ${[...CALC_FUNCTIONS].map((f) => `${f}(…)`).join(', ')}. Results recalc as people type in Present and the HTML export; pictures and PPTX show the defaults. E.g. addNumberInput {name:"price", value:20}, addNumberInput {name:"qty", value:3, min:1}, addResult {formula:"price * qty", prefix:"$", fontSize:48}.`

/** a number input's name: a formula word, unique in the document (form-ops.ts too) */
export function checkName(doc: ArtboardDocument, wanted: string, self?: string): void {
  const problem = inputNameProblem(doc, wanted, self)
  if (problem === 'invalid')
    throw new OpError(`"${wanted}" is not a name: a letter or _, then letters, digits or _`)
  if (problem === 'taken') throw new OpError(`"${wanted}" is taken by another number input`)
}

/** refuses a formula with a problem over the inputs (a value that is not finite may stay) */
function checkCalc(doc: ArtboardDocument, calc: TextCalc): void {
  const problem = formulaProblem(doc, calc)
  if (!problem || problem.code === 'not-finite') return
  const names = numberInputs(doc).map((el) => el.fieldName)
  throw new OpError(
    `formula "${calc.formula}": ${problem.message} (${names.length ? `the number inputs: ${names.join(', ')}` : 'no number inputs yet: add them with addNumberInput first'})`,
  )
}

export function checkBounds(input: Pick<FormControlElement, 'value' | 'min' | 'max'>): void {
  const { min, max } = input
  if (min !== undefined && max !== undefined && min > max)
    throw new OpError(`min ${min} is above max ${max}`)
  const v = Number(input.value)
  if ((min !== undefined && v < min) || (max !== undefined && v > max))
    throw new OpError(`the value ${v} is outside min..max`)
}

function writeInput(el: FormControlElement, set: Record<string, unknown>): void {
  if (set.label !== undefined) el.label = set.label as string
  if (set.value !== undefined) el.value = String(set.value)
  if (set.step !== undefined) el.step = set.step as number
  for (const k of ['min', 'max'] as const)
    if (set[k] === null) delete el[k]
    else if (set[k] !== undefined) el[k] = set[k] as number
  checkBounds(el)
}

/** a new text box from a model's fields (design-ops.ts newElementOf), or its problem */
type BuildElement = (raw: unknown) => CanvasElement | string

export function applyInteractiveOp(
  doc: ArtboardDocument,
  op: Ops[keyof Ops],
  build: BuildElement,
): OpRecord {
  const add = (pageRef: number | string, el: CanvasElement, id?: string) => {
    if (id !== undefined && locate(doc, id)) throw new OpError(`element id "${id}" is already used`)
    if (id !== undefined) el.id = id
    const page = doc.pages[pageIndex(doc, pageRef)]!
    page.elements.push(el)
    return { op: op.op, page: page.id, created: el.id }
  }
  switch (op.op) {
    case 'addNumberInput': {
      const { op: _op, page, name: wanted, id, x, y, width, height, ...set } = op
      const fieldName = wanted ?? freeInputName(doc)
      checkName(doc, fieldName)
      const el = createFormControl('number', {
        fieldName,
        label: fieldName,
        value: '0',
        // a deck's input starts with a 24 px font (presentation.md, Interactive slides)
        ...(doc.kind === 'deck' ? { fontSize: 24 } : {}),
        ...(x !== undefined ? { x } : {}),
        ...(y !== undefined ? { y } : {}),
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {}),
      })
      writeInput(el, set)
      return add(page, el, id)
    }
    case 'addResult': {
      const { op: _op, page, formula, decimals, prefix, suffix, id, ...style } = op
      if ('text' in style || 'paragraphs' in style)
        throw new OpError(
          "a result's text is its formula's value: give formula (and decimals, prefix, suffix)",
        )
      const calc = { formula, decimals: decimals ?? 2, prefix: prefix ?? '', suffix: suffix ?? '' }
      checkCalc(doc, calc)
      const el = build({ ...style, type: 'text', text: CALC_DASH })
      if (typeof el === 'string') throw new OpError(el)
      if (el.type !== 'text') throw new OpError('a result is a text box')
      el.calc = calc
      el.text = calcText(calc, inputValues(doc))
      return add(page, el, id)
    }
    case 'setInteractive': {
      const { el } = element(doc, op.id)
      const keys = Object.keys(op.set)
      const own = isNumberInput(el)
        ? ['name', ...Object.keys(INPUT_FIELDS)]
        : isResult(el)
          ? Object.keys(RESULT_FIELDS)
          : undefined
      if (!own)
        throw new OpError(
          `element "${op.id}" is a ${el.type}, not a number input or a calculated result`,
        )
      const foreign = keys.filter((k) => !own.includes(k))
      const kind = isNumberInput(el) ? 'number input' : 'result'
      if (foreign.length)
        throw new OpError(
          `a ${kind} takes no ${foreign.join(', ')} (its fields: ${own.join(', ')})`,
        )
      if (isNumberInput(el)) {
        if (op.set.name !== undefined) {
          checkName(doc, op.set.name, el.id)
          el.fieldName = op.set.name
        }
        writeInput(el, op.set)
      } else if (isResult(el)) {
        const { formula, decimals, prefix, suffix } = { ...el.calc, ...op.set }
        const calc = { formula, decimals, prefix, suffix }
        checkCalc(doc, calc)
        el.calc = calc
      }
      return { op: op.op, id: el.id }
    }
  }
}

/**
 * Every result's stored text set to its value over the inputs' defaults, in place (on a
 * copy or a draft), after a batch: the CLI has no editor to keep them in step.
 */
export function syncResultTexts(doc: ArtboardDocument): void {
  if (!hasResults(doc)) return
  const values = inputValues(doc)
  for (const page of doc.pages)
    forEachElement(page, (el) => {
      if (!isResult(el)) return
      const text = calcText(el.calc, values)
      if (el.text !== text) el.text = text
      if (el.paragraphs) delete el.paragraphs
    })
}
