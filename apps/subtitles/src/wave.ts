// SPDX-License-Identifier: Apache-2.0
// The linked media's sound for the waveform (docs/spec/subtitles.md, 9), loaded with the first
// linked file.
import { peaks, type Clip } from '@gladoffice/audio-core'

/** enough for a picture of speech */
const RATE = 8000
/**
 * The browser decodes the whole file at its own rate before it resamples: 20 minutes of stereo
 * at 48 kHz take 460 MB for that moment, two hours took 2.8 GB. What is longer or larger is
 * decoded in pieces, which takes more time.
 */
const AT_ONCE_SECONDS = 20 * 60
const AT_ONCE_BYTES = 200 * 1024 * 1024
/** the picture of six hours takes 170 MB */
const MAX_SECONDS = 6 * 60 * 60

export interface Wave {
  clip: Clip
  /** samples a second */
  rate: number
}

const waveOf = (samples: Float32Array, rate: number): Wave => ({
  clip: { source: [samples], offset: 0, length: samples.length, at: 0 },
  rate,
})

/**
 * null: longer than six hours, no sound, a sound the browser cannot decode, or no longer
 * `wanted`
 */
export async function readWave(
  file: File,
  seconds: number,
  wanted: () => boolean,
): Promise<Wave | null> {
  if (!(seconds <= MAX_SECONDS)) return null
  try {
    if (file.size > AT_ONCE_BYTES || seconds > AT_ONCE_SECONDS) {
      const { readLongWave } = await import('./long-wave')
      const samples = await readLongWave(file, seconds, wanted)
      return samples && waveOf(samples, 2000)
    }
    const context = new OfflineAudioContext(1, 1, RATE)
    const buffer = await context.decodeAudioData(await file.arrayBuffer())
    return waveOf(buffer.getChannelData(0), RATE)
  } catch {
    return null
  }
}

/** `columns` pairs of (lowest, highest) from `from` ms on, `scale` ms a column */
export const wavePeaks = (
  { clip, rate }: Wave,
  from: number,
  scale: number,
  columns: number,
): Float32Array => {
  const frame = (ms: number) => (ms * rate) / 1000
  return peaks([clip], frame(from), frame(from + columns * scale), columns)
}
