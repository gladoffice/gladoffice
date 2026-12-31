// SPDX-License-Identifier: Apache-2.0
/** Whether bytes are a `.gladmusic` or a `.gladsound`, by the first ones, as every sound is told (project-media.ts). */
import { storedMimetype } from '@gladoffice/platform/zip-head'
import type { AudioDoc, Channels, Track } from './model'
import { asRecorded } from './recorded'
import { sourceMediaOf } from './source-media'

export const isScoreBytes = (bytes: Uint8Array): boolean =>
  bytes[0] === 0x50
    ? storedMimetype(bytes) === 'application/vnd.gladoffice.music+zip' ||
      // zipped again by another program: named in the ZIP's directory, at its end
      new TextDecoder('latin1').decode(bytes.subarray(-65536)).includes('score.gladmusic')
    : isJsonOf('gladmusic', bytes)

export const isGladsoundBytes = (bytes: Uint8Array): boolean => isJsonOf('gladsound', bytes)

/** whether bytes start a JSON file of our `format` */
function isJsonOf(format: string, bytes: Uint8Array): boolean {
  const head = new TextDecoder().decode(bytes.subarray(0, 1024))
  return new RegExp(`^\\s*\\{[^]*?"format"\\s*:\\s*"${format}"`).test(head)
}

/** whether these channels were made from a score */
export const isScore = (channels: Channels): boolean => {
  const media = sourceMediaOf(channels)
  return !!media && isScoreBytes(media.bytes)
}

/** whether these channels were made from a `.gladsound` */
export const isGladsound = (channels: Channels): boolean => {
  const media = sourceMediaOf(channels)
  return !!media && isGladsoundBytes(media.bytes)
}

/** whether a clip plays a score or a `.gladsound`, of which a sound file holds only the samples */
export const hasScore = (tracks: readonly Track[]): boolean =>
  tracks.some((track) => track.clips.some(({ source }) => isScore(source) || isGladsound(source)))

/** the source of a document that is one whole `.gladsound` and nothing more */
export function onlyGladsound(doc: Pick<AudioDoc, 'tracks' | 'labels'>): Channels | undefined {
  const [track, ...others] = doc.tracks
  const [clip, ...more] = track?.clips ?? []
  return clip &&
    !others.length &&
    !more.length &&
    !doc.labels.length &&
    asRecorded(track!) &&
    !clip.offset &&
    clip.length === clip.source[0]?.length &&
    isGladsound(clip.source)
    ? clip.source
    : undefined
}
