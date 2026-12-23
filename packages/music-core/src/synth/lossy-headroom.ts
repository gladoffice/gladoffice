// SPDX-License-Identifier: Apache-2.0
// Apart from master.ts so playback does not load the true-peak filter: only a lossy export
// needs it (synthesizer.md, Master).
import { truePeak } from '../true-peak'

const LOSSY_CEILING = 10 ** (-1.5 / 20)
/** a lossy export changes no sample under this */
export const LOSSY_KNEE = 10 ** (-3.5 / 20)
// The MP3 encoder's coding noise lifts a dense, hard-driven mix up to about 1.4 dB above
// the true peak of its input (a pop starter at +12 dB, limiter off, 128 to 320 kbit/s), so
// the input stays under −2.5 dBTP for the decoded file to stay under −1 dBTP. The file
// cannot be decoded here to measure it (synthesizer.md, Master).
const LOSSY_TRUE_PEAK = 10 ** (-2.5 / 20)

// Whatever the limiter setting: a lossy file has no room above full scale, so a louder
// sample would clip in every player's decoder. The soft knee is per sample; the true peak
// between samples (a hard-driven mix holds several dB there) is then met by turning the
// whole export down.
export function lossyHeadroom(left: Float32Array, right: Float32Array): void {
  const room = LOSSY_CEILING - LOSSY_KNEE
  for (const channel of [left, right])
    for (let i = 0; i < channel.length; i++) {
      const x = channel[i]!
      const level = Math.abs(x)
      if (level > LOSSY_KNEE)
        channel[i] = Math.sign(x) * (LOSSY_KNEE + room * Math.tanh((level - LOSSY_KNEE) / room))
    }
  const peak = truePeak([left, right])
  if (peak <= LOSSY_TRUE_PEAK) return
  const gain = LOSSY_TRUE_PEAK / peak
  for (const channel of [left, right])
    for (let i = 0; i < channel.length; i++) channel[i] = channel[i]! * gain
}
