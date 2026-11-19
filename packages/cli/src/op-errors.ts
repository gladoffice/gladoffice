// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { closestField, unknownFieldOf } from '@gladoffice/platform/op-catalog'
import type { ErrorReason } from './result'
import { didYouMean } from './suggest'

export { closestField }

export interface OpFailure {
  index: number
  op: string
  error: string
  reason: ErrorReason
  valid_range?: [number, number]
  available?: string[]
  supported?: string[]
  usage?: string
  /** unknown_field: the field, with its path when nested */
  field?: string
  did_you_mean?: string
}

/**
 * The executors' guided errors are prose written for a model: "no element
 * "e_9" on slide 2. Available: [e_2, e_3]." The same facts are lifted into
 * fields here so a program branches on `reason` and reads the ids from
 * `available` instead of parsing the sentence. The message stays verbatim.
 */
export function classifyOpError(index: number, op: string, error: string): OpFailure {
  const f: OpFailure = { index, op, error, reason: 'op_rejected' }
  const usage = /(?:^|\n)(Usage: .+?)(?: Nothing was applied\b.*)?$/s.exec(error)?.[1]
  if (usage) f.usage = usage.trim()
  const list = (label: string): string[] | undefined => {
    const m = new RegExp(`${label}: \\[([^\\]]*)\\]`).exec(error)
    if (!m) return undefined
    return m[1]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  }
  const supported = list('Supported ops')
  const available = list('Available(?: groups)?')
  const range = /out of (?:range|bounds) \((-?\d+)-(-?\d+)\)/.exec(error)
  const blocks = /block index invalid or out of range \(the document has (\d+) blocks?\)/.exec(
    error,
  )
  const unknownField = unknownFieldOf(error)
  if (unknownField) {
    f.reason = 'unknown_field'
    Object.assign(f, unknownField)
  } else if (/unknown op\b/i.test(error)) {
    f.reason = 'unknown_op'
    if (supported) {
      f.supported = supported
      const guess = didYouMean(op, supported)
      if (guess) f.did_you_mean = guess
    }
  } else if (range) {
    f.reason = 'out_of_range'
    f.valid_range = [Number(range[1]), Number(range[2])]
  } else if (blocks) {
    f.reason = 'out_of_range'
    f.valid_range = [0, Number(blocks[1]) - 1]
  } else if (
    available ||
    /\bno (?:element|slide|group|master\/layout part|matching (?:blocks?|paragraphs?))\b/i.test(
      error,
    )
  ) {
    f.reason = 'target_not_found'
    if (available) {
      f.available = available
      // entries read "sp_0 (e_2)": either id may be what the caller mistyped
      const wanted = /no (?:element|slide|group|master\/layout part) "([^"]+)"/.exec(error)?.[1]
      const guess =
        wanted &&
        didYouMean(
          wanted,
          available.flatMap((a) => a.replace(/[()]/g, '').split(/\s+/)),
        )
      if (guess) f.did_you_mean = guess
    }
  }
  return f
}

/** How a rejected batch goes on (docs/spec/agent-editors.md, Op batches); never "resend the whole batch". */
export const RESEND =
  'then resend the batch, or resend it with --mode best-effort so the valid ops apply and only the rejected ones come back'

export function opSuggestion(
  f: OpFailure,
  domain:
    'slides' | 'docs' | 'sheets' | 'design' | 'text' | 'music' | '3d' | 'svg' | 'audio' | 'pdf',
): string {
  // the command that reads the file: the 3D guide domain is `3d`, its command `model3d`
  const command = domain === '3d' ? 'model3d' : domain
  switch (f.reason) {
    case 'unknown_op':
      return f.did_you_mean
        ? `did you mean "${f.did_you_mean}"? (\`gladoffice guide ${domain}\` lists every op), ${RESEND}`
        : `run \`gladoffice guide ${domain}\` for the op list, ${RESEND}`
    case 'unknown_field':
      return f.did_you_mean
        ? `in op ${f.index}, did you mean "${f.did_you_mean}" for "${f.field}"? (\`gladoffice guide ${domain}\` gives each op's fields), ${RESEND}`
        : `drop "${f.field}" from op ${f.index} or rename it to a field the op takes (detail.failures[].usage, \`gladoffice guide ${domain}\`), ${RESEND}`
    case 'out_of_range':
      return `use an index between ${f.valid_range![0]} and ${f.valid_range![1]} (\`gladoffice ${command} read <file> --json\` lists the current ones), ${RESEND}`
    case 'target_not_found':
      return f.did_you_mean
        ? `did you mean "${f.did_you_mean}"? (detail.failures[].available lists the ids on that slide), ${RESEND}`
        : `run \`gladoffice ${command} read <file> --json\` for the current ids${f.available ? ' (see detail.failures[].available)' : ''}, ${RESEND}`
    default:
      return f.usage
        ? `fix op ${f.index} to match its usage line (detail.failures[].usage), ${RESEND}`
        : `fix op ${f.index}, ${RESEND}`
  }
}

/**
 * A misspelt field (`colour` for `color`) must not be dropped without a word: the op is
 * rejected with the closest allowed field (docs/spec/agent-editors.md, MCP coverage › Op
 * batches). `allowed` undefined: the op is unknown here, which the executor reports.
 * `hint` names where a field the op does not take belongs instead.
 */
export function unknownFieldError(
  name: string,
  op: Record<string, unknown>,
  allowed: readonly string[] | undefined,
  hint?: (key: string) => string | undefined,
): string | null {
  if (!allowed) return null
  const unknown = Object.keys(op).filter((key) => key !== 'op' && !allowed.includes(key))
  if (unknown.length === 0) return null
  const named = unknown
    .map((key) => {
      const guess = closestField(key, allowed)
      const elsewhere = guess ? undefined : hint?.(key)
      return guess
        ? `"${key}" (did you mean "${guess}"?)`
        : elsewhere
          ? `"${key}" (${elsewhere})`
          : `"${key}"`
    })
    .join(', ')
  return `${name}: unknown field${unknown.length > 1 ? 's' : ''} ${named}; fields: ${allowed.join(', ') || 'none'}`
}
