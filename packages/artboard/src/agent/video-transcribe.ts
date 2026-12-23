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
        .regex(/^[a-z]{2,3}$/)
        .optional()
        .describe("Whisper's language code, e.g. en, zh (default: detected)"),
      model: z
        .enum(['base', 'small'])
        .optional()
        .describe('base (default) or small: slower, better'),
    })
    .strict()
    .describe(
      "Transcribe the video's speech on the device and replace the captions with word-timed cues. Returns the cue count and the language",
    ),
}

export type TranscribeOp = z.infer<(typeof TRANSCRIBE_SCHEMAS)['transcribeCaptions']>

export const isTranscribeOp = (op: { op: string }): op is TranscribeOp =>
  op.op === 'transcribeCaptions'

const requestOf = (op: Record<string, unknown>): TranscribeRequest => ({
  ...(typeof op.language === 'string' ? { language: op.language } : {}),
  ...(op.model === 'base' || op.model === 'small' ? { model: op.model } : {}),
})
export const transcribeKey = (request: TranscribeRequest): string => JSON.stringify(request)

/** the transcripts a batch's transcribeCaptions ops ask for, which the host makes before it runs */
export function transcribeRequests(
  ops: readonly unknown[],
): { index: number; key: string; request: TranscribeRequest }[] {
  return ops.flatMap((raw, index) => {
    const op = raw as Record<string, unknown> | null
    if (op?.op !== 'transcribeCaptions') return []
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
  const next = replaceCues(doc, transcript.cues)
  if (next.captions) doc.captions = next.captions
  else delete doc.captions
  return { op: op.op, changed: doc.captions?.cues.length ?? 0, language: transcript.language }
}
