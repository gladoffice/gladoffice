// SPDX-License-Identifier: Apache-2.0
// The transcription op of the video op group (docs/spec/stt.md, 5): `transcribeCaptions`
// replaces the captions with the video's speech as word-timed cues, the Captions row's
// Transcribe speech. The host transcribes before the batch runs (`transcribeRequests`,
// `OpContext.transcripts`): the browser's worker in the app, the Node engine in the CLI.
// DOM-free and Node-free.
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import type { ArtboardDocument } from '../types'
import { replaceCues } from '../video/captions'
import type { OpContext, OpRecord, TranscribeRequest } from './op-common'

export const TRANSCRIBE_SCHEMAS = {
  transcribeCaptions: z
    .object({
      op: z.literal('transcribeCaptions'),
      language: z
        .string()
        .regex(/^([a-z]{2,3}|zh-Han[st])$/)
        .optional()
        .describe(
          "Whisper's language code, e.g. en; zh-Hans or zh-Hant for Chinese in simplified or traditional characters (default: detected)",
        ),
      model: z
        .enum(['base', 'small'])
        .optional()
        .describe('base (default) or small: slower, better'),
      from: z
        .string()
        .min(1)
        .optional()
        .describe(
          'voice: the Voice lane only; or the id of one audio clip or media element, and only the captions under it are replaced (default: all speech)',
        ),
    })
    .strict()
    .describe(
      "Transcribe the video's speech on the device and replace the captions with word-timed cues. Returns the cue count and the language",
    ),
}

export type TranscribeOp = z.infer<(typeof TRANSCRIBE_SCHEMAS)['transcribeCaptions']>

export const isTranscribeOp = (op: { op: string }): op is TranscribeOp =>
  op.op === 'transcribeCaptions'

/** a language as it is chosen: Whisper's code, but for Chinese with its script */
export const languageRequest = (
  code: string,
): Pick<TranscribeRequest, 'language' | 'traditional'> => {
  const script = /^zh-Han([st])$/.exec(code)?.[1]
  return script ? { language: 'zh', traditional: script === 't' } : { language: code }
}

const requestOf = (op: Record<string, unknown>): TranscribeRequest => ({
  ...(typeof op.language === 'string' ? languageRequest(op.language) : {}),
  ...(op.model === 'base' || op.model === 'small' ? { model: op.model } : {}),
  ...(typeof op.from === 'string' ? { from: op.from } : {}),
})

/** why a host has nothing to transcribe */
export const noSpeechSound = ({ from }: TranscribeRequest): string =>
  from ? `"${from}" makes no sound in this video` : 'the video has no sound'

export const transcribeKey = (request: TranscribeRequest): string => JSON.stringify(request)

/** the transcripts a batch's transcribeCaptions ops ask for, which the host makes before it runs */
export function transcribeRequests(
  ops: readonly unknown[],
): { index: number; key: string; request: TranscribeRequest }[] {
  return ops.flatMap((raw, index) => {
    const op = raw as Record<string, unknown>
    // an op the batch will refuse asks for nothing: its own refusal names what it takes
    if (!TRANSCRIBE_SCHEMAS.transcribeCaptions.safeParse(op).success) return []
    const request = requestOf(op)
    return [{ index, key: transcribeKey(request), request }]
  })
}

export function applyTranscribeOp(
  doc: ArtboardDocument,
  op: TranscribeOp,
  context: OpContext,
): OpRecord {
  const transcript = context.transcripts?.get(transcribeKey(requestOf(op)))
  if (!transcript) throw new OpError('transcribeCaptions: speech to text is not available here')
  if (!transcript.cues.length)
    return {
      op: op.op,
      changed: 0,
      language: transcript.language,
      warnings: ['no speech was heard: the captions are as they were'],
    }
  const next = replaceCues(doc, transcript.cues, transcript.within)
  if (next.captions) doc.captions = next.captions
  else delete doc.captions
  return { op: op.op, changed: doc.captions?.cues.length ?? 0, language: transcript.language }
}
