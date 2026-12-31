// SPDX-License-Identifier: Apache-2.0
// A part of a recorded camera clip as an MP4 PowerPoint plays: H.264, not in fragments, without
// sound (docs/spec/editors/design-slide-tools.md, Record a talk, PowerPoint).
import { unstampMp4 } from '@gladoffice/audio-core/encoders/mp4-times'
import { blobOf } from '@gladoffice/platform/base64'
import {
  BlobSource,
  BufferTarget,
  CanvasSink,
  Conversion,
  Input,
  MATROSKA,
  MP4,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  WEBM,
} from 'mediabunny'

export interface Mp4Clip {
  bytes: Uint8Array
  /** width by height */
  aspect: number
  /** its first picture, a JPEG */
  poster?: Uint8Array
}

/** `from` and `duration` in ms of the source; rejects where the browser writes no H.264. */
export async function toMp4(src: string, from: number, duration: number): Promise<Mp4Clip> {
  const input = new Input({
    source: new BlobSource(await blobOf(src)),
    formats: [MP4, WEBM, MATROSKA],
  })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new Error('No picture')
    const target = new BufferTarget()
    const conversion = await Conversion.init({
      input,
      output: new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target }),
      tracks: 'primary',
      trim: { start: from / 1000, end: (from + duration) / 1000 },
      // H.264 has even sides only
      video: {
        codec: 'avc',
        quality: QUALITY_HIGH,
        width: track.displayWidth & ~1,
        height: track.displayHeight & ~1,
        fit: 'fill',
      },
      audio: { discard: true },
      showWarnings: false,
    })
    if (!conversion.isValid || conversion.discardedTracks.some((d) => d.track.isVideoTrack()))
      throw new Error('This picture cannot be written as H.264')
    await conversion.execute()
    const first = await new CanvasSink(track).getCanvas(
      Math.max(from / 1000, await track.getFirstTimestamp()),
    )
    const poster = first && (await jpeg(first.canvas))
    return {
      bytes: unstampMp4(new Uint8Array(target.buffer!)),
      aspect: track.displayWidth / track.displayHeight,
      ...(poster ? { poster } : {}),
    }
  } finally {
    input.dispose()
  }
}

async function jpeg(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Uint8Array | null> {
  const blob =
    'convertToBlob' in canvas
      ? await canvas.convertToBlob({ type: 'image/jpeg' })
      : await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg'))
  return blob && new Uint8Array(await blob.arrayBuffer())
}
