// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { closestField, unknownFieldOf } from '@gladoffice/platform/op-catalog'
import type { ErrorReason, Needs } from './result'
import { didYouMean } from './suggest'

export { closestField }

/**
 * One rejected op of a batch, an entry of `detail.failures` (docs/spec/agent-editors.md,
 * Op batches): `code` is the stable error code, `message` the sentence.
 */
export interface OpFailure {
  index: number
  op: string
  code: ErrorReason
  message: string
  valid_range?: [number, number]
  available?: string[]
  supported?: string[]
  usage?: string
  /** unknown_field: the field, with its path when nested */
  field?: string
  did_you_mean?: string
  /** `unavailable`: what the op needs, and where it runs instead */
  needs?: Needs
  run_in?: 'live_tab_execute'
}

/** A rejected op as the engines report it (`@gladoffice/platform/op-catalog`: `error` + `reason`). */
export interface EngineFailure {
  index: number
  op: string
  error: string
  reason: string
}

/**
 * A failure in the CLI's shape, from either shape: the engines (shared with the in-app
 * agent, which keeps its own) say `error` + `reason`.
 */
export function opFailure(f: OpFailure | EngineFailure): OpFailure {
  if (!('error' in f) || typeof f.error !== 'string') return f as OpFailure
  const { error, reason, ...rest } = f as EngineFailure
  return { ...rest, code: reason as ErrorReason, message: withoutExecutorProse(error) }
}

/**
 * The executors speak for an in-app transaction ("Nothing was applied (atomic) — fix this
 * op and resend the whole transaction."); the CLI's batch says what was applied itself.
 */
function withoutExecutorProse(text: string): string {
  return text.replace(/\s*Nothing was applied \(atomic\)[^\n]*/g, '')
}

/** verbs agents reach for, as the catalogues name them (docs/spec/agent-editors.md, unknown_op) */
const VERB_ALIASES: Record<string, string> = {
  remove: 'delete',
  copy: 'duplicate',
  new: 'add',
  insert: 'add',
  create: 'add',
  change: 'set',
  update: 'set',
}

/** an op of the same verb (or its catalogue synonym) and the same ending: addSlide → addBlankSlide */
function sameVerbOp(op: string, supported: readonly string[]): string | undefined {
  const m = /^([a-z]+)([A-Z]\w*)$/.exec(op)
  if (!m) return undefined
  const alias = VERB_ALIASES[m[1]!]
  const verb = alias ?? m[1]!
  // without an alias the name is the op itself, which the caller has already tried
  return (
    (alias ? didYouMean(verb + m[2], supported) : undefined) ??
    supported.find((name) => name.startsWith(verb) && name.endsWith(m[2]!))
  )
}

/** `sp_3 (e_31618e50)`: the durable id in parentheses; anything else as it is. */
const idOnly = (entry: string) => /\(([^()\s]+)\)\s*$/.exec(entry)?.[1] ?? entry

/**
 * The executors' guided errors are prose written for a model: "no element
 * "e_9" on slide 2. Available: [e_2, e_3]." The same facts are lifted into
 * fields here so a program branches on `code` and reads the ids from
 * `available` instead of parsing the sentence. The message stays as written,
 * without the executor's transaction prose.
 */
export function classifyOpError(index: number, op: string, raw: string): OpFailure {
  const error = withoutExecutorProse(raw)
  const f: OpFailure = { index, op, code: 'op_rejected', message: error }
  const usage = /(?:^|\n)(Usage: .+?)$/s.exec(error)?.[1]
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
    f.code = 'unknown_field'
    Object.assign(f, unknownField)
  } else if (/unknown op\b/i.test(error)) {
    f.code = 'unknown_op'
    if (supported) {
      f.supported = supported
      // a shortened name (setHeading) is a prefix of the real one (setHeadingLevel)
      // a synonym verb comes before that: addSlide is addBlankSlide, not addSlideWithLayout
      const guess =
        didYouMean(op, supported) ?? sameVerbOp(op, supported) ?? closestField(op, supported)
      if (guess) f.did_you_mean = guess
    }
  } else if (range) {
    f.code = 'out_of_range'
    f.valid_range = [Number(range[1]), Number(range[2])]
  } else if (blocks) {
    f.code = 'out_of_range'
    f.valid_range = [0, Number(blocks[1]) - 1]
  } else if (
    available ||
    /\bno (?:element|slide|group|block has id|master\/layout part|matching (?:blocks?|paragraphs?))\b/i.test(
      error,
    )
  ) {
    f.code = 'target_not_found'
    if (available) {
      // ids only: entries read "sp_0 (e_2)", and e_2 is the id slides read lists
      f.available = available.map(idOnly)
      const wanted = /no (?:element|slide|group|master\/layout part) "([^"]+)"/.exec(error)?.[1]
      // either id may be what the caller mistyped; the guess is the durable one
      const names = available.map((a) => a.replace(/[()]/g, '').split(/\s+/))
      const guess = wanted && didYouMean(wanted, names.flat())
      const at = guess ? names.findIndex((n) => n.includes(guess)) : -1
      if (at >= 0) f.did_you_mean = f.available[at]
    }
  }
  return f
}

/** How a rejected batch goes on (docs/spec/agent-editors.md, Op batches); never "resend the whole batch". */
export const RESEND =
  'then resend the batch, or resend it with --mode best-effort so the valid ops apply and only the rejected ones come back'

/** RESEND of image and audio, whose ops act on what the ones before them left. */
export const RESEND_IN_ORDER =
  'then resend the batch, or resend it with --mode best-effort so the ops before the first rejected one apply'

/**
 * Why an app-only op (OCR; the PDF image cut-out) does not run here, as
 * tests/headless-parity.json gives it (agent-connector.md, Results and errors).
 */
export const APP_RUNTIME = "needs the app's browser runtime; offered through the live connection"
/** the PDF cut-out is a colour edit of a page image, like opacity and crop: the session is the blocker */
export const PAGE_IMAGE_SESSION =
  "needs the editor's page-image session (P4); offered through the live connection"

/** RESEND for a call that has no modes: every op applies or nothing is written. */
export const RESEND_ALL = 'then send the ops again; nothing was written'

export function opSuggestion(
  f: OpFailure,
  domain:
    | 'slides'
    | 'docs'
    | 'sheets'
    | 'design'
    | 'text'
    | 'music'
    | '3d'
    | 'svg'
    | 'audio'
    | 'subtitles'
    | 'pdf',
  /** how the batch goes on: a call without modes (create_pptx) says it without `--mode` */
  resend = RESEND,
): string {
  // the command that reads the file: the 3D guide domain is `3d`, its command `model3d`
  const command = domain === '3d' ? 'model3d' : domain
  switch (f.code) {
    case 'unknown_op':
      return f.did_you_mean
        ? `did you mean "${f.did_you_mean}"? (\`gladoffice guide ${domain}\` lists every op), ${resend}`
        : `run \`gladoffice guide ${domain}\` for the op list, ${resend}`
    case 'unknown_field':
      return f.did_you_mean
        ? `in op ${f.index}, did you mean "${f.did_you_mean}" for "${f.field}"? (\`gladoffice guide ${domain}\` gives each op's fields), ${resend}`
        : `drop "${f.field}" from op ${f.index} or rename it to a field the op takes (detail.failures[].usage, \`gladoffice guide ${domain}\`), ${resend}`
    case 'out_of_range':
      return `use an index between ${f.valid_range![0]} and ${f.valid_range![1]} (\`gladoffice ${command} read <file> --json\` lists the current ones), ${resend}`
    case 'target_not_found':
      return f.did_you_mean
        ? `did you mean "${f.did_you_mean}"? (detail.failures[].available lists the ids on that slide), ${resend}`
        : `run \`gladoffice ${command} read <file> --json\` for the current ids${f.available ? ' (see detail.failures[].available)' : ''}, ${resend}`
    default:
      return f.usage
        ? `fix op ${f.index} to match its usage line (detail.failures[].usage), ${resend}`
        : `fix op ${f.index}, ${resend}`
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
