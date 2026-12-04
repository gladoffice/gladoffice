// SPDX-License-Identifier: Apache-2.0
/**
 * A music library piece as audio for the in-app agent's addAudioClip (docs/spec/video.md,
 * 6): read from the library, rendered by the preview's synthesizer and encoded to MP3 as
 * the background music picker does (BackgroundMusicDialog). Browser only; loaded on use.
 */
import { openMusicFile } from '@gladoffice/music-core/file'
import type { AudioClip } from '../types'
import { toBase64 } from '@gladoffice/platform/base64'
import { MUSIC_MIME, scoreDataUrl, stereo } from '../media/backgroundMusic'
import { decodeDataUrl } from '../export/html/assets'
import { tempoOf } from '../video/beats'
import { keepSamples, startStream } from '../video/music-stream'
import type { ResolvedAudio } from './op-common'

/**
 * piece `id` as MP3, whole or only its first `seconds`, with the score it rendered: the
 * document's stored `score` when it has one (docs/spec/video.md, 1, Score snapshot), else
 * the library's piece as it is now. The samples stream as they render into the piece's music
 * stream (video/music-stream.ts), which the preview plays at once; the MP3 encoded from them
 * maps back to them, so the preview never decodes it (docs/spec/video.md, 1, The music
 * streams into the preview).
 */
export async function libraryPieceAudio(
  id: string,
  seconds?: number,
  score?: string,
): Promise<ResolvedAudio> {
  const [{ LibraryFiles }, { PreviewPlayer }, { encodeAudio }] = await Promise.all([
    import('@gladoffice/music-library/files'),
    import('@gladoffice/music-library/view'),
    import('@gladoffice/music/audio-encode'),
  ])
  const files = new LibraryFiles()
  // the piece is fetched beside its entry, not after it (a video score's from its shard)
  const stored = score ? decodeDataUrl(score) : null
  const [found, text] = await Promise.all([files.find(id), stored ? stored.bytes : files.piece(id)])
  const meta = found?.piece
  if (!meta && !stored) throw new Error(`no music library piece "${id}"`)
  // a stored score comes from the document: its bytes through the strict gate (UTF-8, kept
  // sounds checked), as Music opens them
  const { doc } = await openMusicFile(text)
  const player = new PreviewPlayer()
  const stream = startStream(id, score)
  try {
    const { left, right, sampleRate } = await player.render(doc, undefined, seconds, (c) => {
      stream.begin(c.length, c.sampleRate)
      stream.push(c.from, c.left, c.right)
    })
    stream.end([left, right])
    const bytes = await encodeAudio(stereo([left, right], sampleRate), 'mp3')
    const src = `data:${MUSIC_MIME};base64,${toBase64(bytes)}`
    keepSamples(src, stream)
    return {
      src,
      // a piece gone from the library keeps the title its score gives
      name: meta?.name ?? (doc.meta.title || id),
      duration: Math.round((left.length / sampleRate) * 1000),
      ...(meta ? tempoOf(meta) : {}),
      // without a stored score, `text` is the library piece's
      score: stored ? score! : scoreDataUrl(text as string),
    }
  } catch (error) {
    if (!stream.settled) stream.fail()
    throw error
  } finally {
    player.dispose()
  }
}

/**
 * The seconds of `piece` that `clips` play (docs/spec/video.md, 1, Templates with sound and
 * captions): to the furthest clip end in the source (`offset + duration × rate`), rounded up
 * to a second; undefined, the whole piece, when a clip of it loops (a loop repeats the
 * source's end).
 */
export function pieceSeconds(clips: readonly AudioClip[], piece: string): number | undefined {
  const of = clips.filter((c) => c.piece === piece)
  if (!of.length || of.some((c) => c.loop)) return undefined
  const rate = (c: AudioClip) => (c.rate && c.rate > 0 ? c.rate : 1)
  return Math.ceil(Math.max(...of.map((c) => (c.offset ?? 0) + c.duration * rate(c))) / 1000)
}

/**
 * a template's library pieces, each rendered only as far as its clips in `music` play, and
 * once for all of them
 */
export function templatePieceAudio(music: readonly AudioClip[]) {
  const renders = new Map<string, Promise<ResolvedAudio>>()
  return (piece: string, score?: string): Promise<ResolvedAudio> => {
    const key = `${piece}\n${score ?? ''}`
    let found = renders.get(key)
    if (!found)
      renders.set(key, (found = libraryPieceAudio(piece, pieceSeconds(music, piece), score)))
    return found
  }
}
