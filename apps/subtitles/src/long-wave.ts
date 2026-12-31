// SPDX-License-Identifier: Apache-2.0
// The waveform of a sound too long to decode at once (docs/spec/subtitles.md, 9): read and decoded
// packet by packet with Mediabunny (MPL-2.0, unmodified), so only the picture is held in memory.
import {
  ADTS,
  AudioSampleSink,
  BlobSource,
  FLAC,
  Input,
  MATROSKA,
  MP3,
  MP4,
  OGG,
  QTFF,
  WAVE,
  WEBM,
} from 'mediabunny'
import { yieldToMain } from '@gladoffice/platform/yield-to-main'

/**
 * The lowest and highest sample of each millisecond, one after the other: 8 KB a second. Null when
 * the file has no sound the browser decodes, or `wanted` says that nobody waits any more.
 */
export async function readLongWave(
  file: Blob,
  seconds: number,
  wanted: () => boolean,
): Promise<Float32Array | null> {
  const input = new Input({
    source: new BlobSource(file),
    formats: [MP4, QTFF, WEBM, MATROSKA, MP3, WAVE, OGG, FLAC, ADTS],
  })
  try {
    const track = await input.getPrimaryAudioTrack()
    if (!track || !(await track.canDecode())) return null
    const out = new Float32Array(Math.ceil(seconds * 1000) * 2)
    let plane = new Float32Array(0)
    let rested = performance.now()
    for await (const sample of new AudioSampleSink(track).samples()) {
      try {
        // PCM is read without one task of its own, so nothing else would run until the end
        if (performance.now() - rested > 30) {
          await yieldToMain()
          rested = performance.now()
        }
        if (!wanted()) return null
        const { numberOfFrames, numberOfChannels, sampleRate, timestamp } = sample
        if (plane.length < numberOfFrames) plane = new Float32Array(numberOfFrames)
        for (let planeIndex = 0; planeIndex < numberOfChannels; planeIndex++) {
          sample.copyTo(plane.subarray(0, numberOfFrames), { planeIndex, format: 'f32-planar' })
          for (let i = 0; i < numberOfFrames; i++) {
            const at = 2 * Math.floor((timestamp + i / sampleRate) * 1000)
            const value = plane[i]!
            // outside the picture both comparisons are with undefined: false
            if (value < out[at]!) out[at] = value
            if (value > out[at + 1]!) out[at + 1] = value
          }
        }
      } finally {
        sample.close()
      }
    }
    return out
  } finally {
    input.dispose()
  }
}
