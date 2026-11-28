// SPDX-License-Identifier: Apache-2.0
import { loudness } from '@gladoffice/audio-core/effects'
import { truePeak } from '@gladoffice/audio-core/true-peak'
import { SAMPLE_RATE } from './timing'

const SPEECH_LUFS = -16
/** Linear amplitude at -1 dBTP. */
const PEAK_CEILING = 10 ** (-1 / 20)

/** Gain to −16 LUFS with the mono line on both mix channels, limited to −1 dBTP. */
export function speechGain(audio: Float32Array, rate = SAMPLE_RATE): number {
  const lufs = loudness([audio, audio], rate)
  if (!Number.isFinite(lufs)) return 1
  return Math.min(10 ** ((SPEECH_LUFS - lufs) / 20), PEAK_CEILING / truePeak([audio]))
}
