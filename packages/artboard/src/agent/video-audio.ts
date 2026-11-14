// SPDX-License-Identifier: Apache-2.0
/**
 * A music library piece as audio for the in-app agent's addAudioClip (docs/spec/video.md,
 * 6): read from the library, rendered by the preview's synthesizer and encoded to MP3 as
 * the background music picker does (BackgroundMusicDialog). Browser only; loaded on use.
 */
import type { MusicDoc } from '@gladoffice/music-core'
import { toBase64 } from '@gladoffice/platform/base64'
import { MUSIC_MIME, stereo } from '../media/backgroundMusic'
import { tempoOf } from '../video/beats'
import type { ResolvedAudio } from './op-common'

export async function libraryPieceAudio(id: string): Promise<ResolvedAudio> {
  const [{ LibraryFiles }, { PreviewPlayer }, { encodeAudio }] = await Promise.all([
    import('@gladoffice/music-library/files'),
    import('@gladoffice/music-library/view'),
    import('@gladoffice/music/audio-encode'),
  ])
  const files = new LibraryFiles()
  const meta = (await files.catalog()).pieces.find((p) => p.id === id)
  if (!meta) throw new Error(`no music library piece "${id}"`)
  const doc = JSON.parse(await files.piece(id)) as MusicDoc
  const player = new PreviewPlayer()
  try {
    const { left, right, sampleRate } = await player.render(doc)
    const bytes = await encodeAudio(stereo([left, right], sampleRate), 'mp3')
    return {
      src: `data:${MUSIC_MIME};base64,${toBase64(bytes)}`,
      name: meta.name,
      duration: Math.round((left.length / sampleRate) * 1000),
      ...tempoOf(meta),
    }
  } finally {
    player.dispose()
  }
}
