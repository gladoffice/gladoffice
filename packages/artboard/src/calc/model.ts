// SPDX-License-Identifier: Apache-2.0
/**
 * Interactive slides, the light part (docs/spec/editors/presentation.md, Interactive
 * slides): which elements are number inputs and calculated results, their names, values
 * and the number format. No formula is parsed here: the evaluator (`./evaluate`) loads
 * only for a document that has a result (`./load`).
 */
import type {
  ArtboardDocument,
  CanvasElement,
  FormControlElement,
  Page,
  TextCalc,
  TextElement,
} from '../types'
import { forEachElement } from '../utils/pages'

/** what a result shows when its formula has a problem */
export const CALC_DASH = '—'

/** the functions a formula may call (the HTML export's walker knows exactly these) */
export const CALC_FUNCTIONS: ReadonlySet<string> = new Set([
  'round',
  'min',
  'max',
  'sum',
  'abs',
  'if',
])

/** an input name: a letter or `_`, then letters, digits or `_` */
const INPUT_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

/** digits after the point a result may show */
export const MAX_DECIMALS = 10

export type NumberInput = FormControlElement & { control: 'number' }
export type ResultElement = TextElement & { calc: TextCalc }

export const isNumberInput = (el: CanvasElement): el is NumberInput =>
  el.type === 'form' && el.control === 'number'

export const isResult = (el: CanvasElement | undefined): el is ResultElement =>
  el?.type === 'text' && el.calc !== undefined

/** whether any page has a calculated result (the evaluator then loads) */
export function hasResults(doc: Pick<ArtboardDocument, 'pages'>): boolean {
  for (const page of doc.pages) {
    let found = false
    forEachElement(page, (el) => {
      if (!found && isResult(el)) found = true
    })
    if (found) return true
  }
  return false
}

/** the document's number inputs, in page order; the first of a repeated name wins */
export function numberInputs(doc: Pick<ArtboardDocument, 'pages'>): NumberInput[] {
  const out: NumberInput[] = []
  const seen = new Set<string>()
  for (const page of doc.pages)
    forEachElement(page, (el) => {
      if (isNumberInput(el) && INPUT_NAME.test(el.fieldName) && !seen.has(el.fieldName)) {
        seen.add(el.fieldName)
        out.push(el)
      }
    })
  return out
}

/** `input1`, `input2`, … : the first name no number input of the document has */
export function freeInputName(
  doc: Pick<ArtboardDocument, 'pages'>,
  taken: Iterable<string> = [],
): string {
  const used = new Set(taken)
  for (const page of doc.pages)
    forEachElement(page, (el) => {
      if (el.type === 'form') used.add(el.fieldName)
    })
  let n = 1
  while (used.has(`input${n}`)) n++
  return `input${n}`
}

/**
 * The name a new field of `page` is sent under (website-app.md, Form controls): its label in
 * lower case with hyphens, letters of any script kept, and a number after a name already taken.
 */
export function freeFieldName(
  page: Page,
  control: FormControlElement['control'],
  label: string,
): string {
  const used = new Set<string>()
  forEachElement(page, (el) => {
    if (el.type === 'form') used.add(el.fieldName)
  })
  const words = label
    .normalize('NFC')
    .toLowerCase()
    .match(/[\p{L}\p{M}\p{N}]+/gu)
  const base = words?.join('-').slice(0, 48) ?? control
  let name = base
  for (let n = 2; used.has(name); n++) name = `${base}-${n}`
  return name
}

/**
 * copies (duplicated or pasted): each number input takes the next free name, and the copied
 * results read the copied inputs; radios keep theirs
 */
export function renameInputCopies<T extends CanvasElement>(
  doc: Pick<ArtboardDocument, 'pages'>,
  els: T[],
): T[] {
  const names = new Map<string, string>()
  const rename = (el: CanvasElement) => {
    if (isNumberInput(el)) {
      const name = freeInputName(doc, names.values())
      names.set(el.fieldName, name)
      el.fieldName = name
    } else if (el.type === 'group') el.children.forEach(rename)
  }
  const reread = (el: CanvasElement) => {
    // a name before "(" is a function, even where an input has that name too
    if (isResult(el))
      el.calc.formula = el.calc.formula.replace(
        /\b[A-Za-z_]\w*\b(?!\s*\()/g,
        (w) => names.get(w) ?? w,
      )
    else if (el.type === 'group') el.children.forEach(reread)
  }
  els.forEach(rename)
  if (names.size) els.forEach(reread)
  return els
}

/**
 * Why `name` cannot be this input's name, or undefined: not an identifier, or another
 * number input of the document has it.
 */
export function inputNameProblem(
  doc: Pick<ArtboardDocument, 'pages'>,
  name: string,
  selfId?: string,
): 'invalid' | 'taken' | undefined {
  if (!INPUT_NAME.test(name)) return 'invalid'
  let taken = false
  for (const page of doc.pages)
    forEachElement(page, (el) => {
      if (isNumberInput(el) && el.id !== selfId && el.fieldName === name) taken = true
    })
  return taken ? 'taken' : undefined
}

/** a number from an input's text: empty or unreadable counts as 0; clamped to min and max */
export function inputValue(
  el: Pick<FormControlElement, 'min' | 'max'>,
  text: string | number,
): number {
  let v = typeof text === 'number' ? text : Number(text.trim() === '' ? 0 : text)
  if (!Number.isFinite(v)) v = 0
  if (el.min !== undefined && v < el.min) v = el.min
  if (el.max !== undefined && v > el.max) v = el.max
  return v
}

/** every input's value by name: its default, or what was typed (`typed`, by name) */
export function inputValues(
  doc: Pick<ArtboardDocument, 'pages'>,
  typed: Readonly<Record<string, string | number>> = {},
): Record<string, number> {
  const out: Record<string, number> = Object.create(null)
  for (const el of numberInputs(doc))
    out[el.fieldName] = inputValue(
      el,
      Object.hasOwn(typed, el.fieldName) ? typed[el.fieldName]! : el.value,
    )
  return out
}

/** 1234567.891 with 2 decimals → "1,234,567.89"; the same text the HTML export's walker writes */
export function formatNumber(value: number, decimals: number): string {
  const d = Math.max(0, Math.min(MAX_DECIMALS, Math.trunc(decimals) || 0))
  const fixed = Math.abs(value).toFixed(d)
  const [int, frac] = fixed.split('.') as [string, string | undefined]
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  // -0.00 shows as 0.00
  const negative = value < 0 && Number(fixed) !== 0
  return `${negative ? '-' : ''}${grouped}${frac !== undefined ? `.${frac}` : ''}`
}

/** what a result shows for a value (undefined: a problem, the dash) */
export const resultText = (calc: TextCalc, value: number | undefined): string =>
  value === undefined || !Number.isFinite(value)
    ? CALC_DASH
    : `${calc.prefix}${formatNumber(value, calc.decimals)}${calc.suffix}`

/** a new result's settings: the first input's name as its formula */
export const newCalc = (doc: Pick<ArtboardDocument, 'pages'>): TextCalc => ({
  formula: numberInputs(doc)[0]?.fieldName ?? '',
  decimals: 2,
  prefix: '',
  suffix: '',
})

/** a result's settings from a .glad file, or null when they are unusable */
export function cleanCalc(raw: unknown): TextCalc | null {
  if (!raw || typeof raw !== 'object') return null
  const c = raw as Record<string, unknown>
  if (typeof c.formula !== 'string') return null
  const decimals =
    typeof c.decimals === 'number' && Number.isFinite(c.decimals)
      ? Math.max(0, Math.min(MAX_DECIMALS, Math.trunc(c.decimals)))
      : 2
  const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, 40) : '')
  return {
    formula: c.formula.slice(0, 200),
    decimals,
    prefix: text(c.prefix),
    suffix: text(c.suffix),
  }
}
