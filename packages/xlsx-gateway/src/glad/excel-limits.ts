// SPDX-License-Identifier: Apache-2.0
/** Excel's own limits, for the editor, the ops and the CLI (docs/spec/editors/spreadsheet.md, Limits). */
import { splitFormulaForRewrite } from '../domain/formula-shift'

const SHEET_NAME_MAX = 31
export const CELL_TEXT_MAX = 32_767
const FORMULA_MAX = 8_192
/** The largest range a chart is read from; ours, not Excel's. */
export const CHART_GRID_CELLS = 2_000

/** Whether Excel takes `formula` as it is written, its long quoted texts in pieces. */
export const fitsFormula = (formula: string): boolean =>
  formula.length <= FORMULA_MAX && joinLongTexts(formula).length <= FORMULA_MAX

/** Whether a cell can hold `value`, a formula when it starts with "=". */
export const fitsCell = (value: unknown): boolean =>
  typeof value !== 'string' ||
  (value.startsWith('=') ? fitsFormula(value) : value.length <= CELL_TEXT_MAX)
export const CELL_LIMIT_ERROR =
  'Excel holds at most 32,767 characters in a cell and 8,192 in a formula.'

/** `text` to `max` characters, never half a surrogate pair. */
export const cutText = (text: string, max: number): string =>
  text.length <= max ? text : text.slice(0, max).replace(/[\ud800-\udbff]$/, '')

/** What a pivot cache's `sharedItems` says of a field with an item over 255 characters. */
export const longTextAttribute = (items: readonly string[]): string =>
  items.some((item) => item.length > 255) ? ' longText="1"' : ''

/** As in Excel, taken names are compared in lower case. */
export function takeName(prefix: string, taken: Set<string>, number: number): string {
  while (taken.has(`${prefix}${number}`.toLowerCase())) number++
  const name = `${prefix}${number}`
  taken.add(name.toLowerCase())
  return name
}

export function takeColumnName(text: string, taken: Set<string>): string {
  if (!text) return takeName('Column', taken, 1)
  if (taken.has(text.toLowerCase())) return takeName(text, taken, 2)
  taken.add(text.toLowerCase())
  return text
}

/** Excel keeps this name, in any case, for its own change log. */
export const isReservedSheetName = (name: string): boolean => name.toLowerCase() === 'history'

/**
 * `name` as Excel takes it: itself where it can stand, else "Name (2)", "Name (3)" against the
 * taken names (any case), cut to make room for the suffix.
 */
export function dedupeSheetName(name: string, taken: Iterable<string> = []): string {
  const used = new Set([...taken].map((entry) => entry.toLowerCase()))
  const free = (candidate: string) =>
    !used.has(candidate.toLowerCase()) && !isReservedSheetName(candidate)
  if (name.length <= SHEET_NAME_MAX && !/[\\/?*[\]:]|^'|'$/.test(name) && free(name)) return name
  const clean = name.replace(/[\\/?*[\]:]/g, '_').replace(/^'+/, '')
  for (let n = 1; ; n += 1) {
    const suffix = n === 1 ? '' : ` (${n})`
    // the cut may leave half a character, a space or an apostrophe, which cannot end a name
    const base = clean.slice(0, SHEET_NAME_MAX - suffix.length).replace(/[\s'\ud800-\udbff]+$/, '')
    const candidate = `${base || 'Sheet1'}${suffix}`
    if (free(candidate)) return candidate
  }
}

/** Excel counts a header's or footer's parts together, with the &L, &C and &R before each. */
export function headerFooterFits(
  parts:
    | { left?: string | undefined; center?: string | undefined; right?: string | undefined }
    | null
    | undefined,
): boolean {
  const texts = [parts?.left, parts?.center, parts?.right].filter((text) => !!text)
  return texts.reduce((length, text) => length + 2 + text!.length, 0) <= 255
}

/**
 * A quoted text in a formula holds at most 255 characters: a longer one is written as the
 * same text joined from pieces. An array constant takes no `&` and stays as it is.
 */
export function joinLongTexts(formula: string): string {
  if (formula.length <= 257) return formula
  let braces = 0
  return splitFormulaForRewrite(formula)
    .map((part, index) => {
      if (index % 2 === 0) braces += part.split('{').length - part.split('}').length
      if (index % 2 === 0 || braces > 0 || !part.startsWith('"')) return part
      // a doubled quote is one character, and a surrogate pair is never cut
      const pieces = part.slice(1, -1).match(/(?:""|[^"]){1,255}(?<![\ud800-\udbff])/g) ?? []
      return pieces.length < 2 ? part : `(${pieces.map((piece) => `"${piece}"`).join('&')})`
    })
    .join('')
}
