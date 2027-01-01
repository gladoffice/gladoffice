// SPDX-License-Identifier: Apache-2.0
/**
 * What the in-app agent reads for a video batch before it runs: the music pieces its
 * addAudioClip and addPhotos ops name (docs/spec/video.md, 6) and the speech its tts ops ask for
 * (docs/spec/tts.md, 9) and the transcripts its transcribeCaptions ops ask for
 * (docs/spec/stt.md, 5), made by the browser clients loaded on use
 * (`@gladoffice/tts-ui/agent-speech`, which refuses until the person has downloaded the
 * speech files once), and the clips its zoomPath ops name, watched (docs/spec/video.md, 15). A
 * file path is the CLI's.
 */
import { isAttachmentReference } from '@gladoffice/platform/agent-attachment'
import type { OpFailure } from '@gladoffice/platform/op-catalog'
import {
  message,
  type OpContext,
  type ResolvedAudio,
  type ResolvedSpeech,
  type ResolvedTranscript,
} from './op-common'
import { audioRequests } from './video-ops'
import { speechRequests } from './video-speech'
import { noSpeechSound, transcribeRequests } from './video-transcribe'
import { watchClips } from './video-zoom'
import type { ArtboardDocument } from '../types'
import { storedScore } from '../video/clips'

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
  run: { signal: AbortSignal; progress?(progress: { done: number }): void },
  piece: (id: string, score?: string) => Promise<ResolvedAudio> = renderPiece,
  doc?: ArtboardDocument,
  file?: (reference: string) => Promise<ResolvedAudio>,
): Promise<
  | (Required<Pick<OpContext, 'audio' | 'speech' | 'transcripts'>> & Pick<OpContext, 'watched'>)
  | { failure: OpFailure }
  | 'stopped'
> {
  const { signal } = run
  const audio = new Map<string, ResolvedAudio>()
  for (const request of audioRequests(ops, doc)) {
    const failure = (error: string) => ({
      failure: {
        index: request.index,
        op: request.op,
        error,
        reason: 'target_not_found' as const,
      },
    })
    const attached = request.file !== undefined && file && isAttachmentReference(request.file)
    if (request.file !== undefined && !attached)
      return failure(
        'a file path is read by the CLI only: in the app give sound, piece or a sound the user attached ("attachment:<index>")',
      )
    if (audio.has(request.key) && !request.heard) continue
    try {
      // a piece the video already stores renders its stored score (video.md, 1, Score snapshot)
      const id = request.piece!
      const sound =
        request.clip ??
        (attached ? await file(request.file!) : await piece(id, doc && storedScore(doc, id)))
      const heard = request.heard && (await (await import('./photo-host')).heardMusic(sound.src))
      audio.set(request.key, { ...sound, ...heard })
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
        speech.set(key, await agentSpeech(request, run))
      } catch (error) {
        if (signal.aborted) return 'stopped'
        return {
          failure: { index, op: 'tts', error: `tts: ${message(error)}`, reason: 'op_rejected' },
        }
      }
    }
  }
  const transcripts = new Map<string, ResolvedTranscript>()
  const asked = transcribeRequests(ops)
  if (asked.length && doc) {
    const [{ transcriber }, { transcribeVideo }, { locale }] = await Promise.all([
      import('@gladoffice/stt/client'),
      import('../video/transcribe'),
      import('../i18n'),
    ])
    for (const { index, key, request } of asked) {
      if (transcripts.has(key)) continue
      const failure = (error: string) => ({
        failure: { index, op: 'transcribeCaptions', error, reason: 'op_rejected' as const },
      })
      try {
        // as for tts, the agent never starts the first-use download: the person decides
        // about it in the Transcribe speech dialog
        const found = await transcriber.availability(request.model)
        if (found.state === 'missing')
          return failure('speech to text is not available in this build')
        if (found.state === 'download')
          return failure(
            'the speech model is not downloaded: Transcribe speech… on the Captions row downloads it once',
          )
        const made = await transcribeVideo(
          doc,
          { traditional: locale.current === 'zh-TW', ...request },
          { signal },
        )
        if (!made) return failure(noSpeechSound(request))
        transcripts.set(key, made)
      } catch (error) {
        if (signal.aborted) return 'stopped'
        return failure(`transcribeCaptions: ${message(error)}`)
      }
    }
  }
  const seen =
    doc &&
    (await watchClips(ops, doc, async (src) => {
      const [{ watchClip }, { blobOf }] = await Promise.all([
        import('../video/watch-clip'),
        import('@gladoffice/platform/base64'),
      ])
      return watchClip(await blobOf(src), { signal })
    }))
  if (signal.aborted) return 'stopped'
  if (seen && 'failure' in seen) return seen
  return { audio, speech, transcripts, ...seen }
}
