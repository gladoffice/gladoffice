// SPDX-License-Identifier: Apache-2.0
// The app's side of addPhotos (docs/spec/photo-film.md): the photos' pixels and a sound file's
// beat, read in the browser. Loaded on use, by the assistant and the Uploads panel.
import { decodeAudio } from '../export/video/audio-decode'
import { readPhoto, type PhotoRead } from '../photos/read'
import { picturePixels, within } from '../utils/picture-pixels'
import { hearBeat } from '../video/heard-beat'

/** what is read of each photo; one that cannot be decoded is left out */
export async function readPhotos(sources: readonly string[]): Promise<Map<string, PhotoRead>> {
  const read = new Map<string, PhotoRead>()
  for (const src of sources)
    try {
      read.set(src, readPhoto(await picturePixels(src, (w, h) => within(512, w, h))))
    } catch {
      continue
    }
  return read
}

/** a sound's whole length, ms, and its tempo when a steady beat is heard */
export async function heardMusic(src: string) {
  const { channels, sampleRate } = await decodeAudio(src, { copy: false })
  const duration = Math.round((1000 * (channels[0]?.length ?? 0)) / sampleRate)
  return { duration, ...hearBeat(channels, sampleRate) }
}
