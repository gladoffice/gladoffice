// SPDX-License-Identifier: Apache-2.0
/**
 * The speech op of the video op group (docs/spec/tts.md, 9): `tts` puts text spoken offline
 * on the Voice lane at `at` with word-timed captions, the Voice lane action of the Video
 * editor (video/narration.ts). The host makes the speech before the batch runs
 * (`speechRequests`, `OpContext.speech`): the browser client in the app, the Node engine in
 * the CLI. DOM-free and Node-free.
 */
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import type { ArtboardDocument } from '../types'
import { CLIP_REFUSALS } from '../video/clips'
import { VIDEO_MAX } from '../video/model'
import { addNarration } from '../video/narration'
import { wordsToCues } from '@gladoffice/platform/subtitles'
import type { OpContext, OpRecord, SpeechRequest } from './op-common'

export const SPEECH_SCHEMAS = {
  tts: z
    .object({
      op: z.literal('tts'),
      text: z.string().min(1).max(5000).describe('what to say (Chinese or English)'),
      voice: z
        .string()
        .min(1)
        .optional()
        .describe('a voice id (default: the first of the language)'),
      speed: z.number().min(0.5).max(2).optional().describe('times normal speed, 1 is normal'),
      lang: z
        .enum(['zh', 'en'])
        .optional()
        .describe("the text's language (default: from the text)"),
      at: z
        .number()
        .int()
        .min(0)
        .max(VIDEO_MAX)
        .optional()
        .describe('where it starts, ms (default 0)'),
    })
    .strict()
    .describe(
      'Speak text offline onto the Voice lane at `at` with word-timed captions, replacing the captions it overlaps. Returns the clip id and its length',
    ),
}

export type SpeechOp = z.infer<(typeof SPEECH_SCHEMAS)['tts']>

export const isSpeechOp = (op: { op: string }): op is SpeechOp => op.op === 'tts'

/** the request of a tts op, and its key in `OpContext.speech` */
const requestOf = (op: Record<string, unknown>): SpeechRequest => ({
  text: String(op.text),
  ...(typeof op.voice === 'string' ? { voice: op.voice } : {}),
  ...(typeof op.speed === 'number' ? { speed: op.speed } : {}),
  ...(op.lang === 'zh' || op.lang === 'en' ? { lang: op.lang } : {}),
})
export const speechKey = (request: SpeechRequest): string => JSON.stringify(request)

/** the speech a batch's tts ops ask for, which the host makes before it runs */
export function speechRequests(
  ops: readonly unknown[],
): { index: number; key: string; request: SpeechRequest }[] {
  return ops.flatMap((raw, index) => {
    const op = raw as Record<string, unknown> | null
    if (op?.op !== 'tts' || typeof op.text !== 'string' || !op.text) return []
    const request = requestOf(op)
    return [{ index, key: speechKey(request), request }]
  })
}

/** the clip's name: the text's first 40 characters, an ellipsis when cut */
function clipName(text: string): string {
  const chars = [...text.replace(/\s+/g, ' ').trim()]
  return chars.length > 40 ? `${chars.slice(0, 40).join('').trimEnd()}…` : chars.join('')
}

export function applySpeechOp(doc: ArtboardDocument, op: SpeechOp, context: OpContext): OpRecord {
  const speech = context.speech?.get(speechKey(requestOf(op)))
  if (!speech) throw new OpError('tts: speech is not available here')
  const at = op.at ?? 0
  const lang = op.lang ?? (/\p{Script=Han}/u.test(op.text) ? 'zh' : 'en')
  const made = addNarration(doc, {
    speech,
    at,
    name: clipName(op.text),
    cues: wordsToCues(speech.words, lang, at),
  })
  if ('refusal' in made) throw new OpError(CLIP_REFUSALS[made.refusal])
  doc.audio = made.doc.audio
  if (made.doc.captions) doc.captions = made.doc.captions
  return { op: op.op, id: made.clip.id, duration: made.clip.duration }
}
