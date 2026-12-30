// SPDX-License-Identifier: Apache-2.0
/**
 * The caption ops of the video op group (docs/spec/video.md, 10, AI and CLI): replace all
 * cues (the natural way to write or translate them), add, change and remove one, and the
 * style; each with the timeline's own producers (video/captions.ts) on the batch's draft.
 * A subtitle file path in `setCaptions` is the CLI's: it reads the file into `cues` before
 * the batch runs. DOM-free and Node-free.
 */
import { z } from 'zod'
import { didYouMean, OpError } from '@gladoffice/platform/op-catalog'
import type { ArtboardDocument, CaptionCue } from '../types'
import type { CaptionWord } from '../types-video'
import { MAX_WORDS, wordsProblem } from '../video/caption-words'
import {
  CAPTION_BACKGROUNDS,
  CAPTION_POSITIONS,
  CAPTION_SIZE_MAX,
  CAPTION_SIZE_MIN,
  CUE_DEFAULT,
  CUE_MIN,
  CUE_TEXT_MAX,
  MAX_CUES,
  addCue,
  fitCues,
  removeCue,
  replaceCues,
  setCaptionStyle,
  setCue,
} from '../video/captions'
import { VIDEO_MAX, cueText } from '../video/model'
import type { OpRecord } from './op-common'
import { fontFamilies } from './validate'

const ms = (what: string) => z.number().describe(`${what}, ms ≥ 0 on the video clock`)
const text = z
  .string()
  .max(CUE_TEXT_MAX)
  .describe(`the caption, at most ${CUE_TEXT_MAX} characters; \\n breaks a line`)
/** setCaptionStyle's size unit (agents passed px; docs/spec/video.md, 10, AI and CLI) */
const SIZE_SHARE = `a share of the frame's short side, ${CAPTION_SIZE_MIN}-${CAPTION_SIZE_MAX}, never px: 0.046 is about 50 px on a 1080 px frame`
const SIZE_UNIT = `size is ${SIZE_SHARE}`
const words = z
  .array(z.object({ t0: ms('spoken from'), t1: ms('spoken until'), text: z.string() }).strict())
  .max(MAX_WORDS)
  .describe(
    "each word's times on the video clock (karaoke with setCaptionStyle readColor/unreadColor): inside the cue, sorted, not overlapping, spelling the text (spaces and punctuation aside)",
  )
const cue = z
  .object({ start: ms('shown from'), end: ms('shown until'), text, words: words.optional() })
  .strict()
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/)

export const CAPTION_SCHEMAS = {
  setCaptions: z
    .object({
      op: z.literal('setCaptions'),
      cues: z.array(cue).max(MAX_CUES).optional(),
      file: z.string().optional().describe('a local .srt or .vtt file path (the CLI only)'),
    })
    .strict()
    .describe(
      `Replace every caption: give cues (sorted, not overlapping; at most ${MAX_CUES}) or a subtitle file. The way to write or translate them all`,
    ),
  addCaption: z
    .object({
      op: z.literal('addCaption'),
      start: ms('shown from'),
      end: ms(`shown until (default start + ${CUE_DEFAULT})`).optional(),
      text,
      words: words.optional(),
      id: z.string().min(1).optional(),
    })
    .strict()
    .describe('Add one caption where no other shows. Returns its id'),
  setCaption: z
    .object({
      op: z.literal('setCaption'),
      id: z.string().describe('a caption id'),
      start: ms('shown from').optional(),
      end: ms('shown until').optional(),
      text: text.optional(),
      words: words.nullable().optional(),
    })
    .strict()
    .describe(
      'Move, trim or rewrite a caption; it stops at its neighbours. Its words move with it; a new text without words, or words null, drops them',
    ),
  removeCaption: z
    .object({ op: z.literal('removeCaption'), id: z.string().describe('a caption id') })
    .strict()
    .describe('Remove a caption'),
  setCaptionStyle: z
    .object({
      op: z.literal('setCaptionStyle'),
      font: z
        .string()
        .optional()
        .describe("a self-hosted family (guide fonts); default the document's body font"),
      size: z
        .number()
        .min(CAPTION_SIZE_MIN, { error: SIZE_UNIT })
        .max(CAPTION_SIZE_MAX, { error: SIZE_UNIT })
        .optional()
        .describe(`the text size: ${SIZE_SHARE} (default 0.05)`),
      color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional()
        .describe('#RRGGBB (default #FFFFFF)'),
      background: z
        .enum(CAPTION_BACKGROUNDS)
        .optional()
        .describe('behind the text (default plate)'),
      position: z.enum(CAPTION_POSITIONS).optional().describe('default bottom'),
      readColor: hex
        .nullable()
        .optional()
        .describe("#RRGGBB of a word-timed caption's spoken words (default color; null resets)"),
      unreadColor: hex
        .nullable()
        .optional()
        .describe('#RRGGBB of the words still to come (default color; null resets)'),
    })
    .strict()
    .describe('How every caption looks'),
}

export type CaptionOp = {
  [K in keyof typeof CAPTION_SCHEMAS]: z.infer<(typeof CAPTION_SCHEMAS)[K]>
}[keyof typeof CAPTION_SCHEMAS]

export const isCaptionOp = (op: { op: string }): op is CaptionOp => op.op in CAPTION_SCHEMAS

/** a cue's times in range: from 0, at least 200 ms, never past 30 minutes */
function timesInRange(start: number, end: number, where = ''): void {
  if (!(start >= 0 && start <= VIDEO_MAX - CUE_MIN))
    throw new OpError(
      `${where}start ${start} is outside 0-${VIDEO_MAX - CUE_MIN} ms`,
      'out_of_range',
      {
        valid_range: [0, VIDEO_MAX - CUE_MIN],
      },
    )
  if (!(end >= start + CUE_MIN && end <= VIDEO_MAX))
    throw new OpError(
      `${where}end ${end} is outside ${start + CUE_MIN}-${VIDEO_MAX} ms (at least ${CUE_MIN} ms after start)`,
      'out_of_range',
      { valid_range: [start + CUE_MIN, VIDEO_MAX] },
    )
}

function cueOf(doc: ArtboardDocument, id: string): CaptionCue {
  const cues = doc.captions?.cues ?? []
  const hit = cues.find((c) => c.id === id)
  if (hit) return hit
  const ids = cues.map((c) => c.id)
  const guess = didYouMean(id, ids)
  throw new OpError(`no caption "${id}"`, 'target_not_found', {
    available: ids,
    ...(guess ? { did_you_mean: guess } : {}),
  })
}

/** a word table that breaks a rule refuses the op, naming the cue and the rule */
function checkWords(
  c: { start: number; end: number; text: string; words?: CaptionWord[] | null },
  where = '',
): void {
  if (!c.words) return
  const problem = wordsProblem({ ...c, text: cueText(c.text) }, c.words)
  if (problem) throw new OpError(`${where}${problem}`, 'out_of_range')
}

/** applies a caption op to the batch's draft */
export function applyCaptionOp(doc: ArtboardDocument, op: CaptionOp): OpRecord {
  const keep = (next: ArtboardDocument) => {
    if (next.captions) doc.captions = next.captions
    else delete doc.captions
  }
  switch (op.op) {
    case 'setCaptions': {
      if (op.file !== undefined)
        throw new OpError('a subtitle file is read by the CLI only: give cues here')
      if (!op.cues) throw new OpError('give cues (or, in the CLI, a subtitle file)')
      op.cues.forEach((c, i) => {
        timesInRange(c.start, c.end, `cue ${i}: `)
        checkWords(c, `cue ${i}: `)
      })
      const next = replaceCues(doc, op.cues)
      const old = doc.captions?.cues ?? []
      const cues = next.captions?.cues ?? []
      if (
        old.length === cues.length &&
        cues.every((cue, i) => {
          const prior = old[i]!
          return (
            cue.start === prior.start &&
            cue.end === prior.end &&
            cue.text === prior.text &&
            cue.words?.length === prior.words?.length &&
            (cue.words ?? []).every((word, j) => {
              const other = prior.words![j]!
              return word.t0 === other.t0 && word.t1 === other.t1 && word.text === other.text
            })
          )
        })
      )
        return { op: op.op, changed: 0 }
      keep(next)
      return { op: op.op, changed: doc.captions?.cues.length ?? 0 }
    }
    case 'addCaption': {
      const end = op.end ?? op.start + CUE_DEFAULT
      timesInRange(op.start, end)
      if (op.id !== undefined && doc.captions?.cues.some((c) => c.id === op.id))
        throw new OpError(`caption id "${op.id}" is already used`)
      const over = doc.captions?.cues.find((c) => c.start < end && op.start < c.end)
      if (over)
        throw new OpError(
          `it overlaps caption "${over.id}" (${over.start}-${over.end} ms): captions never overlap`,
          'out_of_range',
        )
      checkWords({ start: op.start, end, text: op.text, words: op.words })
      const made = addCue(doc, op.start, op.text, end - op.start, op.id, op.words)
      if ('refusal' in made)
        throw new OpError(
          made.refusal === 'too-many'
            ? `a video holds at most ${MAX_CUES} captions`
            : 'there is no room there',
        )
      keep(made.doc)
      return { op: op.op, created: made.id }
    }
    case 'setCaption': {
      const c = cueOf(doc, op.id)
      if (
        op.start === undefined &&
        op.end === undefined &&
        op.text === undefined &&
        op.words === undefined
      )
        throw new OpError('give start, end, text or words')
      timesInRange(op.start ?? c.start, op.end ?? c.end)
      checkWords({
        start: op.start ?? c.start,
        end: op.end ?? c.end,
        text: op.text ?? c.text,
        words: op.words,
      })
      keep(setCue(doc, c.id, { start: op.start, end: op.end, text: op.text, words: op.words }))
      return { op: op.op, id: c.id }
    }
    case 'removeCaption': {
      cueOf(doc, op.id)
      keep(removeCue(doc, op.id))
      return { op: op.op, id: op.id }
    }
    case 'setCaptionStyle': {
      const { op: _op, ...patch } = op
      if (!Object.keys(patch).length) throw new OpError('give a field to change')
      if (patch.font !== undefined && !fontFamilies().includes(patch.font)) {
        const guess = didYouMean(patch.font, fontFamilies())
        throw new OpError(`unknown font "${patch.font}" (guide fonts)`, 'target_not_found', {
          ...(guess ? { did_you_mean: guess } : {}),
        })
      }
      // null resets a karaoke colour (back to the text colour)
      const { readColor, unreadColor, ...rest } = patch
      keep(
        setCaptionStyle(doc, {
          ...rest,
          ...(readColor !== undefined ? { readColor: readColor ?? undefined } : {}),
          ...(unreadColor !== undefined ? { unreadColor: unreadColor ?? undefined } : {}),
        }),
      )
      return { op: op.op }
    }
  }
}

/** the captions as `design read` shows them (none: absent) */
export function captionsSummary(doc: ArtboardDocument) {
  const c = doc.captions
  if (!c) return {}
  return {
    captions: {
      cues: c.cues.map(({ id, start, end, text, words }) => ({
        id,
        start,
        end,
        text,
        ...(words ? { words } : {}),
      })),
      ...(c.style ? { style: c.style } : {}),
    },
  }
}

/** the setCaptions ops of a batch that name a subtitle file the host reads first */
export function subtitleRequests(ops: readonly unknown[]): { index: number; file: string }[] {
  return ops.flatMap((raw, index) => {
    const op = raw as { op?: unknown; file?: unknown } | null
    return op?.op === 'setCaptions' && typeof op.file === 'string' ? [{ index, file: op.file }] : []
  })
}

/** check hints: a cue past the video's end; a cue faster than 25 characters a second */
export function captionHints(doc: ArtboardDocument, length: number) {
  const out: { id: string; issue: 'past-end' | 'fast'; cps?: number }[] = []
  for (const c of fitCues(doc.captions?.cues ?? [])) {
    if (c.end > length) out.push({ id: c.id, issue: 'past-end' })
    const cps = [...c.text.replace(/\s+/g, ' ').trim()].length / ((c.end - c.start) / 1000)
    if (cps > 25) out.push({ id: c.id, issue: 'fast', cps: Math.round(cps) })
  }
  return out
}

export const CAPTION_NOTES = [
  'Captions: one track of cues { id, start, end, text, words? } on the video clock, sorted and never overlapping, shown at the bottom of the frame and burned into the export. setCaptions replaces them all (write or translate them that way; the CLI also takes a .srt or .vtt file), addCaption, setCaption, removeCaption, setCaptionStyle { font, size (a share of the frame’s short side, never px: 0.046 is about 50 px on a 1080 px frame), color, background plate | outline | none, position bottom | top, readColor, unreadColor }. design read shows captions: { cues, style }.',
  'Karaoke: a cue’s words [{ t0, t1, text }] on the video clock (voice clip start + aligner times), inside the cue, sorted, spelling its text (spaces and punctuation aside); readColor for spoken words, unreadColor for the rest. A moved cue moves its words; new text without words drops them.',
]
