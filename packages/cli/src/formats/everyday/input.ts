// SPDX-License-Identifier: Apache-2.0
// What the functions of `everyday` are given (docs/spec/tools.md, Command line and MCP): text
// from flags, text or JSON values from an agent.
import { exact, readNumber, writeNumber, type Exact } from '@gladoffice/tools-core/calc'
import type { CommandResult } from '../../result'
import { CliError, EXIT, type ErrorReason } from '../../result'
import { didYouMean } from '../../suggest'

export type Input = Readonly<Record<string, unknown>>
export type Answer = CommandResult | Promise<CommandResult>

export const wrong = (
  message: string,
  suggestion?: string,
  supported?: readonly string[],
  reason: ErrorReason = 'invalid_argument',
) => new CliError(EXIT.usage, message, supported && { supported }, { reason, suggestion })

export const has = (input: Input, field: string): boolean => input[field] !== undefined

export function guess(typed: string, names: readonly string[]): string | undefined {
  const near = didYouMean(typed, names)
  return near && `did you mean ${near}?`
}

export const unknownField = (input: Input, fields: readonly string[]): string | undefined =>
  Object.keys(input).find((field) => !fields.includes(field))

/**
 * A JSON number in digits. A double holds 15 of them for certain: a longer one may have been
 * another number before it was read, which no answer may call exact.
 */
function digitsOf(value: number, field: string): string {
  const typed = String(value)
  const digits = typed.replace(/e.*/, '').replace(/\D/g, '').replace(/^0+/, '')
  if (!(Math.abs(value) < 1e15) || digits.length > 15)
    throw wrong(
      `\`${field}\` has more digits than a JSON number keeps`,
      `give it as a string: "${field}": "…"`,
    )
  return typed
}

/** a field's text as it is given, a number's too; undefined when it is not given */
export function asGiven(input: Input, field: string): string | undefined {
  const value = input[field]
  if (value === undefined) return undefined
  if (typeof value === 'number') return digitsOf(value, field)
  if (typeof value === 'string' && value.trim()) return value
  throw wrong(`\`${field}\` must be text or a number, and not empty`)
}

export const text = (input: Input, field: string): string | undefined =>
  asGiven(input, field)?.trim()

export function needed(input: Input, field: string): string {
  const value = text(input, field)
  if (value === undefined)
    throw wrong(`\`${field}\` is missing`, undefined, undefined, 'missing_argument')
  return value
}

export function number(input: Input, field: string): Exact {
  const value = needed(input, field)
  if (typeof input[field] === 'number') return exact(value)
  // a longer one is no number somebody means, and would only take time
  const read = value.length <= 200 ? readNumber(value, 'en') : null
  if (!read)
    throw wrong(
      `\`${field}\` is no number: ${value.slice(0, 60)}`,
      'write digits with a point, such as 1234.5',
    )
  return read
}

/** a number as text, and whether that is all of it */
export function written(value: Exact): { result: string; exact: boolean } {
  const result = writeNumber(value, 'en', { grouped: false })
  const back = exact(result)
  return { result, exact: back.n * value.d === value.n * back.d }
}

/** a number to read: at most 12 digits, `≈` before a rounded one */
export function short(value: Exact): string {
  const result = writeNumber(value, 'en', { digits: 12, grouped: false })
  const back = exact(result)
  return back.n * value.d === value.n * back.d ? result : `≈${result}`
}
