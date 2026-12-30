// SPDX-License-Identifier: Apache-2.0
/**
 * A score as a sound (docs/spec/audio.md, Score tracks): a clip whose source is a `.gladmusic`
 * plays the samples the synthesizer makes of it, and the project keeps the score. The host
 * renders (its Worker or Node, with its own place for the synthesizer's data files); here are
 * the reading and the shape, the same for each.
 */
import type { MusicDoc } from '@gladoffice/music-core'
import type { Channels, Track } from './model'
import { isScoreBytes } from './score-bytes'
import { sourceMediaOf } from './source-media'

/** whether these channels were made from a score */
export const isScore = (channels: Channels): boolean => {
  const media = sourceMediaOf(channels)
  return !!media && isScoreBytes(media.bytes)
}

/** whether a clip plays a score, which only a project keeps */
export const hasScore = (tracks: readonly Track[]): boolean =>
  tracks.some((track) => track.clips.some((clip) => isScore(clip.source)))

/** the score of a `.gladmusic`, through its strict gate */
export async function readScore(bytes: Uint8Array): Promise<MusicDoc> {
  const { isMusicPackage, openMusicFile } = await import('@gladoffice/music-core/file')
  if (!isMusicPackage(bytes)) return (await openMusicFile(bytes)).doc
  return (await import('@gladoffice/music-core/package')).readMusicPackage(bytes).doc
}

/** a rendered score as a decoder gives a sound */
export const scoreSound = (made: {
  left: Float32Array
  right: Float32Array
  sampleRate: number
}): { channels: Channels; sampleRate: number } => ({
  channels: [made.left, made.right],
  sampleRate: made.sampleRate,
})
