// SPDX-License-Identifier: Apache-2.0
/**
 * Why a video does not open, and whether its picture can be shown (docs/spec/viewers.md,
 * Video): the container read once by the reader Save As uses, loaded only on these paths.
 */
import type { Key } from './i18n'

/** what the container holds: null when the reader cannot read it */
export type Holds = { video: boolean; audio: boolean } | null

export async function readTracks(blob: Blob): Promise<Holds> {
  const { BlobSource, Input, MATROSKA, MP4, QTFF, WEBM } = await import('./media')
  const input = new Input({ source: new BlobSource(blob), formats: [MP4, QTFF, WEBM, MATROSKA] })
  try {
    const tracks = await input.getTracks()
    return {
      video: tracks.some((t) => t.isVideoTrack()),
      audio: tracks.some((t) => t.isAudioTrack()),
    }
  } catch {
    return null
  } finally {
    input.dispose()
  }
}

/** a file the browser did not open: damaged (unreadable, or no track) or a browser limit */
export const openFailure = (holds: Holds): 'damaged' | 'limit' =>
  holds && (holds.video || holds.audio) ? 'limit' : 'damaged'

/** the stage's note for a picture the browser cannot decode, if any */
export const pictureNote = (holds: Holds): Key | null =>
  holds?.video ? (holds.audio ? 'noPicture' : 'noPictureSilent') : null
