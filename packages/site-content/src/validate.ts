// SPDX-License-Identifier: Apache-2.0
// What is wrong with an entry's values, before they are saved (docs/spec/site-content.md, 3).
import type { Field, Locales } from './config'
import { isData, same } from './data'
import { dateFormat, readDate } from './dates'

export interface Problem {
  /** the field's place: `links[0].url`, `title.fr` */
  at: string
  reason:
    'required' | 'type' | 'pattern' | 'short' | 'long' | 'few' | 'many' | 'low' | 'high' | 'choice'
  /** the limit, or the pattern's own message */
  detail?: string
}

/** the choices of a select field */
export const choicesOf = ({ options }: Field): { value: unknown; label: string }[] =>
  (Array.isArray(options.values) ? options.values : []).map((each: unknown) =>
    isData(each)
      ? { value: each.value, label: String(each.label ?? each.value) }
      : { value: each, label: String(each) },
  )

const HEX = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i
const blank = (value: unknown) => value == null || value === ''

/** what a pattern may take, in milliseconds */
const PATIENCE = 100

/**
 * Whether `text` has the form of `regex`. Some patterns take twice as long for each further letter and
 * cannot be stopped, so ever longer pieces from both ends go first; past the time a text counts as right.
 */
function hasForm(text: string, regex: RegExp): boolean {
  const until = Date.now() + PATIENCE
  for (let length = 1; length < text.length; length++) {
    regex.test(`${text.slice(0, length)}\0`)
    regex.test(text.slice(-length))
    if (Date.now() > until) return true
  }
  return regex.test(text)
}

/**
 * The problems of `values`. A value the file has already (`was`) is no problem: a person may save
 * another field beside it.
 */
export function problemsIn(
  fields: Field[],
  values: unknown,
  was?: unknown,
  locales?: Locales,
): Problem[] {
  const problems: Problem[] = []
  const tell = (at: string, reason: Problem['reason'], detail?: unknown) =>
    void problems.push({ at, reason, ...(detail === undefined ? {} : { detail: String(detail) }) })

  function one(field: Field, value: unknown, old: unknown, at: string): void {
    const { type, options, pattern } = field
    if (type === 'object') {
      if (!isData(value)) return tell(at, 'type')
      return all(field.fields, value, old, `${at}.`)
    }
    if (type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) return tell(at, 'type')
      if (typeof options.min === 'number' && value < options.min) tell(at, 'low', options.min)
      if (typeof options.max === 'number' && value > options.max) tell(at, 'high', options.max)
      return
    }
    if (type === 'boolean') return typeof value === 'boolean' ? undefined : tell(at, 'type')
    if (type === 'select')
      return choicesOf(field).some((choice) => same(choice.value, value))
        ? undefined
        : tell(at, 'choice')
    if (typeof value !== 'string') return tell(at, 'type')
    if (type === 'date') {
      const format = dateFormat(field)
      // a file that had its date in another form may keep that form
      const other = typeof old === 'string' && !!old && !!format && !readDate(old, format)
      if (format && !other && !readDate(value, format)) tell(at, 'type')
      return
    }
    if (type === 'color') {
      const hex = options.format === undefined || options.format === 'hex'
      if (hex && !HEX.test(value)) tell(at, 'type')
      return
    }
    if (type !== 'string' && type !== 'text') return
    const { minlength, maxlength } = options
    if (typeof minlength === 'number' && value.length < minlength) tell(at, 'short', minlength)
    if (typeof maxlength === 'number' && value.length > maxlength) tell(at, 'long', maxlength)
    if (pattern && !hasForm(value, pattern.regex)) tell(at, 'pattern', pattern.message)
  }

  function value(field: Field, value: unknown, old: unknown, at: string): void {
    if (same(value, old) && old !== undefined) return
    const { list } = field
    if (!list) {
      if (blank(value)) return field.required ? tell(at, 'required') : undefined
      return one(field, value, old, at)
    }
    if (value != null && !Array.isArray(value)) return tell(at, 'type')
    const items: unknown[] = value ?? []
    if (!items.length) return field.required ? tell(at, 'required') : undefined
    if (list.min !== undefined && items.length < list.min) tell(at, 'few', list.min)
    if (list.max !== undefined && items.length > list.max) tell(at, 'many', list.max)
    const olds: unknown[] = Array.isArray(old) ? old : []
    items.forEach((item, i) => {
      if (blank(item)) tell(`${at}[${i}]`, 'required')
      else if (!olds.some((each) => same(each, item))) one(field, item, olds[i], `${at}[${i}]`)
    })
  }

  function all(fields: Field[], values: unknown, was: unknown, before: string): void {
    const [now, old] = [isData(values) ? values : {}, isData(was) ? was : {}]
    for (const field of fields) {
      // these the person cannot change here
      if (field.type === 'other' || field.readonly || field.hidden) continue
      const at = before + field.name
      if (!field.localized || locales?.scheme !== 'fields')
        value(field, now[field.name], old[field.name], at)
      else
        for (const { code } of locales.codes) {
          const [mine, own] = [now[field.name], old[field.name]]
          value(
            field,
            isData(mine) ? mine[code] : undefined,
            isData(own) ? own[code] : undefined,
            `${at}.${code}`,
          )
        }
    }
  }

  all(fields, values, was, '')
  return problems
}
