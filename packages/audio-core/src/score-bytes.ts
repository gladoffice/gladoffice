// SPDX-License-Identifier: Apache-2.0
/** Whether bytes are a `.gladmusic`, by its first ones, as every sound is told (project-media.ts). */
import { storedMimetype } from '@gladoffice/platform/zip-head'
import type { Channels, Track } from './model'
import { sourceMediaOf } from './source-media'

export const isScoreBytes = (bytes: Uint8Array): boolean =>
  bytes[0] === 0x50
    ? storedMimetype(bytes) === 'application/vnd.gladoffice.music+zip' ||
      // zipped again by another program: named in the ZIP's directory, at its end
      new TextDecoder('latin1').decode(bytes.subarray(-65536)).includes('score.gladmusic')
    : /^\uFEFF?\s*\{[^]*?"format"\s*:\s*"gladmusic"/.test(
        new TextDecoder().decode(bytes.subarray(0, 1024)),
      )

/** whether these channels were made from a score */
export const isScore = (channels: Channels): boolean => {
  const media = sourceMediaOf(channels)
  return !!media && isScoreBytes(media.bytes)
}

/** whether a clip plays a score, which only a project keeps */
export const hasScore = (tracks: readonly Track[]): boolean =>
  tracks.some((track) => track.clips.some((clip) => isScore(clip.source)))
