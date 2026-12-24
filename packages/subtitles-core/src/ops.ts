// SPDX-License-Identifier: Apache-2.0
/**
 * The subtitle op catalogue (docs/spec/subtitles.md, 8), shared by the CLI, the MCP server and
 * the subtitle editor's agent: the edits of ./edit with times in seconds.
 */
import { z } from 'zod'
import {
  didYouMean,
  type JsonSchema,
  normalizeOps,
  opAliasIndex,
  type OpCatalogBody,
  OpError,
  type OpFailure,
  schemaFieldError,
  signatureOf,
} from '@gladoffice/platform/op-catalog'
import { checkDocument, cueSpeed, type CueIssue } from './check'
import { plainText, type SubtitleDoc } from './document'
import {
  addCue,
  deleteCues,
  mergeCues,
  replaceText,
  setCue,
  shift,
  sortCues,
  splitCue,
  stretch,
  SubtitleEditError,
  sync,
} from './edit'

const cueId = z.number().int().min(1)
const id = cueId.describe('1-based cue id from subtitles read')
const seconds = z.number().min(0).describe('seconds')
const range = {
  ids: z.array(cueId).min(1).optional().describe('only these cues, 1-based ids (default: all)'),
  from: cueId.optional().describe('1-based id: this cue and every one after it, instead of ids'),
}

const OP_SCHEMAS = {
  setCue: z
    .object({
      op: z.literal('setCue'),
      id,
      start: seconds.optional(),
      end: seconds.optional(),
      text: z.string().optional().describe("\\n between lines; the file's own markup is allowed"),
    })
    .describe('Change a cue: only the fields given'),
  addCue: z
    .object({
      op: z.literal('addCue'),
      start: seconds,
      end: seconds,
      text: z.string(),
      after: cueId.optional().describe('put it after this 1-based cue id (default: by its time)'),
    })
    .describe('Add a cue; the record gives its id'),
  deleteCues: z
    .object({ op: z.literal('deleteCues'), ids: z.array(cueId).min(1).describe('1-based ids') })
    .describe('Delete cues'),
  splitCue: z
    .object({
      op: z.literal('splitCue'),
      id,
      at: seconds.optional().describe('seconds: where the second cue starts'),
      first: z
        .string()
        .min(1)
        .optional()
        .describe("the beginning of the cue's text that stays in the first cue"),
    })
    .describe(
      'Split a cue; without at the time follows the text, without first the text is cut near that time, at a line break or between words; the record gives the second cue its id',
    ),
  mergeCues: z
    .object({ op: z.literal('mergeCues'), ids: z.array(cueId).min(2).describe('1-based ids') })
    .describe('Merge cues that follow each other into the first'),
  sortCues: z.object({ op: z.literal('sortCues') }).describe('Order the cues by start'),
  replaceText: z
    .object({
      op: z.literal('replaceText'),
      find: z.string().min(1),
      replace: z.string(),
      regex: z
        .boolean()
        .optional()
        .describe('find is a JavaScript regular expression; replace takes $1, $<name> and $&'),
      matchCase: z.boolean().optional(),
      ids: range.ids,
    })
    .describe('Replace every occurrence in the text, markup left alone'),
  shift: z
    .object({
      op: z.literal('shift'),
      seconds: z.number().describe('seconds later, or sooner when negative'),
      ...range,
    })
    .describe('Move cues in time'),
  stretch: z
    .object({
      op: z.literal('stretch'),
      factor: z.number().positive().describe('multiplier of every time'),
      ...range,
    })
    .describe(
      'Stretch or shrink the times, as another frame rate needs: a file made for 25 fps shown at 23.976 takes 25/23.976 = 1.0427',
    ),
  sync: z
    .object({
      op: z.literal('sync'),
      points: z
        .array(z.object({ id, start: seconds.describe('seconds: when it has to start') }))
        .length(2),
      ...range,
    })
    .describe('Shift and stretch so that two cues start when they are heard'),
} as const

type OpName = keyof typeof OP_SCHEMAS
const OP_NAMES = Object.keys(OP_SCHEMAS) as OpName[]
type Op = { [K in OpName]: z.infer<(typeof OP_SCHEMAS)[K]> }[OpName]

const EXAMPLES: Partial<Record<OpName, string>> = {
  setCue: '{"op":"setCue","id":3,"text":"Good evening,\\neverybody."}',
  addCue: '{"op":"addCue","start":12.4,"end":14.1,"text":"Wait!"}',
  splitCue: '{"op":"splitCue","id":7,"first":"I never said that."}',
  replaceText: '{"op":"replaceText","find":"colour","replace":"color"}',
  shift: '{"op":"shift","seconds":-1.5,"from":12}',
  sync: '{"op":"sync","points":[{"id":1,"start":4.2},{"id":310,"start":2650.8}]}',
}

const GROUPS: { name: string; summary: string; ops: OpName[] }[] = [
  {
    name: 'cues',
    summary: 'text, times, add, delete, split, merge, order, replace',
    ops: ['setCue', 'addCue', 'deleteCues', 'splitCue', 'mergeCues', 'sortCues', 'replaceText'],
  },
  {
    name: 'timing',
    summary: 'shift, stretch, sync at two points',
    ops: ['shift', 'stretch', 'sync'],
  },
]

let cached: OpCatalogBody | undefined

/** one entry per op with its JSON schema, without the CLI's fingerprint */
export function subtitleOpCatalogBody(): OpCatalogBody {
  cached ??= {
    domain: 'subtitles',
    groups: GROUPS,
    ops: GROUPS.flatMap(({ name, ops }) =>
      ops.map((op) => {
        const schema = z.toJSONSchema(OP_SCHEMAS[op], { io: 'input' }) as JsonSchema
        const example = EXAMPLES[op]
        return {
          op,
          group: name,
          signature: signatureOf(schema),
          note: OP_SCHEMAS[op].description,
          schema,
          ...(example ? { examples: [example] } : {}),
        }
      }),
    ),
  }
  return cached
}

function parseOp(raw: unknown): Op {
  const name = (raw as { op?: unknown } | null)?.op
  if (typeof name !== 'string' || !Object.hasOwn(OP_SCHEMAS, name)) {
    const guess = typeof name === 'string' ? didYouMean(name, OP_NAMES) : undefined
    throw new OpError(
      `unknown op "${String(name)}". Supported ops: [${OP_NAMES.join(', ')}]`,
      'unknown_op',
      { supported: OP_NAMES, ...(guess ? { did_you_mean: guess } : {}) },
    )
  }
  const schema = subtitleOpCatalogBody().ops.find((entry) => entry.op === name)!.schema!
  const usage = `Usage: ${name} ${signatureOf(schema)}`
  const unknown = schemaFieldError(raw as Record<string, unknown>, schema, { usage })
  if (unknown) throw unknown
  const parsed = OP_SCHEMAS[name as OpName].safeParse(raw)
  if (parsed.success) return parsed.data as Op
  const issue = parsed.error.issues[0]!
  throw new OpError(`${issue.path.join('.') || name}: ${issue.message}`, 'op_rejected', { usage })
}

export interface SubtitleOpRecord {
  op: string
  /** how many cues it changed */
  cues: number
  /** the cue it made */
  id?: number
}

const ms = (s: number) => Math.round(s * 1000)

function applyOne(doc: SubtitleDoc, op: Op): { doc: SubtitleDoc; id?: number; count?: number } {
  const find = (id: number) => {
    const cue = doc.cues.find((one) => one.id === id)
    if (!cue) throw new SubtitleEditError('noCue', `no cue ${id}`)
    return cue
  }
  const forward = (start: number, end: number) => {
    if (end <= start)
      throw new OpError(`the end (${end / 1000} s) is not after the start (${start / 1000} s)`)
  }
  const chosen = ({ ids, from }: { ids?: number[]; from?: number }) => {
    if (from === undefined) return ids
    if (ids) throw new OpError('give ids or from, not both')
    return doc.cues.slice(doc.cues.indexOf(find(from))).map((cue) => cue.id)
  }
  switch (op.op) {
    case 'setCue': {
      const cue = find(op.id)
      const start = op.start === undefined ? undefined : ms(op.start)
      const end = op.end === undefined ? undefined : ms(op.end)
      if (start !== undefined || end !== undefined) forward(start ?? cue.start, end ?? cue.end)
      return {
        doc: setCue(doc, op.id, {
          ...(start === undefined ? {} : { start }),
          ...(end === undefined ? {} : { end }),
          ...(op.text === undefined ? {} : { text: op.text }),
        }),
      }
    }
    case 'addCue': {
      const cue = { start: ms(op.start), end: ms(op.end), text: op.text }
      forward(cue.start, cue.end)
      return addCue(doc, cue, op.after)
    }
    case 'deleteCues':
      return { doc: deleteCues(doc, op.ids) }
    case 'splitCue': {
      const { text } = find(op.id)
      if (op.first !== undefined && !text.startsWith(op.first))
        throw new OpError("first is not the beginning of the cue's text", 'target_not_found')
      return splitCue(doc, op.id, {
        ...(op.first === undefined ? {} : { offset: op.first.length }),
        ...(op.at === undefined ? {} : { time: ms(op.at) }),
      })
    }
    case 'mergeCues':
      return { doc: mergeCues(doc, op.ids) }
    case 'sortCues':
      return { doc: sortCues(doc) }
    case 'replaceText': {
      const { find: wanted, replace, ...options } = op
      const done = replaceText(doc, wanted, replace, options)
      if (!done.count)
        throw new OpError(
          `text not found: ${JSON.stringify(wanted.slice(0, 80))}`,
          'target_not_found',
        )
      return done
    }
    case 'shift':
      return { doc: shift(doc, chosen(op), ms(op.seconds)) }
    case 'stretch':
      return { doc: stretch(doc, chosen(op), op.factor) }
    case 'sync': {
      const [a, b] = op.points.map((point) => ({ from: find(point.id).start, to: ms(point.start) }))
      return { doc: sync(doc, chosen(op), [a!, b!]) }
    }
  }
}

/** cues that are in one document and not, as they are, in the other */
function changedCues(before: SubtitleDoc, after: SubtitleDoc): number {
  if (before === after) return 0
  const old = new Set(before.cues)
  const kept = after.cues.filter((cue) => old.has(cue)).length
  return Math.max(before.cues.length, after.cues.length) - kept
}

/** Runs a batch: the first rejected op stops it and comes back with its index; `doc` is untouched. */
export function applySubtitleOps(
  doc: SubtitleDoc,
  given: readonly unknown[],
): { doc: SubtitleDoc; records: SubtitleOpRecord[] } | { failure: OpFailure } {
  const ops = normalizeOps(opAliasIndex(subtitleOpCatalogBody().ops), [...given])
  const records: SubtitleOpRecord[] = []
  let now = doc
  for (const [index, raw] of ops.entries()) {
    try {
      const op = parseOp(raw)
      const done = applyOne(now, op)
      records.push({
        op: op.op,
        cues:
          op.op === 'sortCues' && done.doc !== now ? now.cues.length : changedCues(now, done.doc),
        ...(done.id === undefined ? {} : { id: done.id }),
      })
      now = done.doc
    } catch (error) {
      const op = String((raw as { op?: unknown } | null)?.op ?? '?')
      if (error instanceof OpError)
        return {
          failure: { index, op, error: error.message, reason: error.reason, ...error.extra },
        }
      if (!(error instanceof SubtitleEditError)) throw error
      const reason = error.code === 'noCue' ? 'target_not_found' : 'op_rejected'
      return { failure: { index, op, error: error.message, reason } }
    }
  }
  return { doc: now, records }
}

const round = (value: number) => Math.round(value * 1000) / 1000

/** what an agent reads of a document: `count` cues from cue `from` on, times in seconds */
export function describeSubtitles(
  doc: SubtitleDoc,
  { from, count = 500 }: { from?: number; count?: number } = {},
) {
  const first = from === undefined ? 0 : doc.cues.findIndex((cue) => cue.id === from)
  const shown = first < 0 ? [] : doc.cues.slice(first, first + count)
  const next = doc.cues[first + shown.length]
  return {
    format: doc.format,
    cues: doc.cues.length,
    seconds: round(doc.cues.reduce((end, cue) => Math.max(end, cue.end), 0) / 1000),
    ...(doc.badTimes.length ? { unreadableLines: doc.badTimes } : {}),
    content: shown.map((cue) => {
      const plain = plainText(doc.format, cue.text)
      return {
        id: cue.id,
        start: round(cue.start / 1000),
        end: round(cue.end / 1000),
        text: cue.text,
        ...(plain === cue.text ? {} : { plain }),
        charsPerSecond: Math.round(cueSpeed(doc.format, cue) ?? 0),
      }
    }),
    ...(next && shown.length ? { more: { from: next.id } } : {}),
  }
}

/** a finding as a sentence; `message` in English, for agents and the CLI */
export function describeIssue({ code, value, limit }: CueIssue): string {
  switch (code) {
    case 'times':
      return 'the end is not after the start'
    case 'empty':
      return 'no text'
    case 'order':
      return 'starts before the cue above it (sortCues orders them)'
    case 'overlap':
      return `the next cue starts ${value} ms before this one ends`
    case 'gap':
      return `${value} ms before the next cue: at least ${limit} ms, or none`
    case 'speed':
      return `${value} characters a second, more than ${limit}`
    case 'line':
      return `a line of ${value} characters, more than ${limit}`
  }
}

/** the check as every surface answers it */
export const checkSubtitles = (doc: SubtitleDoc) =>
  checkDocument(doc).map((issue) => ({ ...issue, message: describeIssue(issue) }))
