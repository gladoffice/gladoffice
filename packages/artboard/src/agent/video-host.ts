// SPDX-License-Identifier: Apache-2.0
/**
 * What the in-app agent reads for a video batch before it runs: the music pieces its
 * addAudioClip ops name (docs/spec/video.md, 6) and the speech its tts ops ask for
 * (docs/spec/tts.md, 9), made by the browser client loaded on use
 * (`@gladoffice/tts-ui/agent-speech`, which refuses until the person has downloaded the
 * speech files once). A file path is the CLI's.
 */
import { isAttachmentReference } from '@gladoffice/platform/agent-attachment'
import type { OpFailure } from '@gladoffice/platform/op-catalog'
import type { OpContext, ResolvedAudio, ResolvedSpeech } from './op-common'
import { audioRequests } from './video-ops'
import { speechRequests } from './video-speech'
import type { ArtboardDocument } from '../types'
import { storedScore } from '../video/clips'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** a library piece rendered as the background music picker renders it, loaded on use */
const renderPiece = (id: string, score?: string) =>
  import('./video-audio').then((m) => m.libraryPieceAudio(id, undefined, score))

/**
 * the batch's audio and speech, a failure naming the op, or `stopped` when the run stopped;
 * `piece` renders a music piece (default: the library's, with `doc`'s stored score of it);
 * `file` reads a sound the user attached (`attachment:<index>`, agent-editors.md, The
 * user's files)
 */
export async function videoContext(
  ops: readonly unknown[],
  { signal }: { signal: AbortSignal },
  piece: (id: string, score?: string) => Promise<ResolvedAudio> = renderPiece,
  doc?: Pick<ArtboardDocument, 'audio' | 'pages'>,
  file?: (reference: string) => Promise<ResolvedAudio>,
): Promise<Required<Pick<OpContext, 'audio' | 'speech'>> | { failure: OpFailure } | 'stopped'> {
  const audio = new Map<string, ResolvedAudio>()
  for (const request of audioRequests(ops)) {
    const failure = (error: string) => ({
      failure: {
        index: request.index,
        op: 'addAudioClip',
        error,
        reason: 'target_not_found' as const,
      },
    })
    const attached = request.file !== undefined && file && isAttachmentReference(request.file)
    if (request.file !== undefined && !attached)
      return failure(
        'a file path is read by the CLI only: in the app give sound, piece or a sound the user attached ("attachment:<index>")',
      )
    if (audio.has(request.key)) continue
    try {
      // a piece the video already stores renders its stored score (video.md, 1, Score snapshot)
      const id = request.piece!
      audio.set(
        request.key,
        attached ? await file(request.file!) : await piece(id, doc && storedScore(doc, id)),
      )
    } catch (error) {
      if (signal.aborted) return 'stopped'
      return failure(message(error))
    }
    if (signal.aborted) return 'stopped'
  }
  const speech = new Map<string, ResolvedSpeech>()
  const requests = speechRequests(ops)
  if (requests.length) {
    const { agentSpeech } = await import('@gladoffice/tts-ui/agent-speech')
    for (const { index, key, request } of requests) {
      if (speech.has(key)) continue
      try {
        speech.set(key, await agentSpeech(request, signal))
      } catch (error) {
        if (signal.aborted) return 'stopped'
        return {
          failure: { index, op: 'tts', error: `tts: ${message(error)}`, reason: 'op_rejected' },
        }
      }
    }
  }
  return { audio, speech }
}
