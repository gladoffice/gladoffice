// SPDX-License-Identifier: Apache-2.0
// The linked media's sound for the waveform (docs/spec/subtitles.md, 9), loaded with the first
// linked file.
import { peaks, type Clip } from '@gladoffice/audio-core'

/** enough for a picture of speech */
const RATE = 8000
/**
 * The browser decodes the whole file at its own rate before it resamples: 20 minutes of stereo
 * at 48 kHz take 460 MB for that moment, two hours took 2.8 GB
 */
const MAX_SECONDS = 20 * 60
const MAX_BYTES = 200 * 1024 * 1024

export interface Wave {
  clip: Clip
}

/** null: too long or too large to decode at once, no sound, or a sound the browser cannot decode */
export async function readWave(file: File, seconds: number): Promise<Wave | null> {
  if (file.size > MAX_BYTES || !(seconds <= MAX_SECONDS)) return null
  try {
    const context = new OfflineAudioContext(1, 1, RATE)
    const buffer = await context.decodeAudioData(await file.arrayBuffer())
    return {
      clip: { source: [buffer.getChannelData(0)], offset: 0, length: buffer.length, at: 0 },
    }
  } catch {
    return null
  }
}

/** `columns` pairs of (lowest, highest) from `from` ms on, `scale` ms a column */
export const wavePeaks = (
  { clip }: Wave,
  from: number,
  scale: number,
  columns: number,
): Float32Array => {
  const frame = (ms: number) => (ms * RATE) / 1000
  return peaks([clip], frame(from), frame(from + columns * scale), columns)
}
