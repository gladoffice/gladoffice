// SPDX-License-Identifier: Apache-2.0
/**
 * The true peak (ITU-R BS.1770-4, Annex 2): every channel 4× oversampled with the
 * recommendation's 48-tap interpolation filter (four phases of 12 taps), the largest
 * magnitude of the samples and of the points between them. Floating point, so the 12 dB
 * input attenuation the recommendation gives for fixed-point meters is left out. Here
 * rather than in audio-core so the music master's lossy headroom can use it (audio-core
 * depends on music-core).
 */
type Channels = readonly Float32Array[]

/** the filter's four phases (BS.1770-4, Table 2.1), each 12 taps */
const PHASES = [
  [
    0.001708984375, 0.010986328125, -0.0196533203125, 0.033203125, -0.0594482421875,
    0.1373291015625, 0.97216796875, -0.102294921875, 0.047607421875, -0.026611328125,
    0.014892578125, -0.00830078125,
  ],
  [
    -0.0291748046875, 0.029296875, -0.0517578125, 0.089111328125, -0.16650390625, 0.465087890625,
    0.77978515625, -0.2003173828125, 0.1015625, -0.0582275390625, 0.0330810546875, -0.0189208984375,
  ],
  [
    -0.0189208984375, 0.0330810546875, -0.0582275390625, 0.1015625, -0.2003173828125, 0.77978515625,
    0.465087890625, -0.16650390625, 0.089111328125, -0.0517578125, 0.029296875, -0.0291748046875,
  ],
  [
    -0.00830078125, 0.014892578125, -0.026611328125, 0.047607421875, -0.102294921875, 0.97216796875,
    0.1373291015625, -0.0594482421875, 0.033203125, -0.0196533203125, 0.010986328125,
    0.001708984375,
  ],
].map((taps) => Float64Array.from(taps))
const TAPS = 12

/** the samples before a piece that its first point needs */
export const TRUE_PEAK_CONTEXT = TAPS - 1

/**
 * the largest true-peak magnitude over the channels (linear; 1 is 0 dBTP). `piece`: the
 * channels are cut out of a longer signal and start with `TRUE_PEAK_CONTEXT` samples of what
 * comes before, so only the points that lie whole inside are read: silence put at a cut
 * would invent peaks.
 */
export function truePeak(channels: Channels, piece = false): number {
  const [h0, h1, h2, h3] = PHASES as [Float64Array, Float64Array, Float64Array, Float64Array]
  let max = 0
  // the last 12 input samples as a ring written twice, so recent[at + k] is x[j - k] with no
  // wrap; the signal has 11 zeros before and after, so every output point sums 12 taps, and
  // no copy of a long export is held in memory
  const recent = new Float64Array(2 * TAPS)
  for (const x of channels) {
    const n = x.length
    recent.fill(0)
    let at = 0
    // output point j (each phase p) sums x[j - k] * h_p[k], k = 0..11
    for (let j = 0; j < (piece ? n : n + TAPS - 1); j++) {
      at = at === 0 ? TAPS - 1 : at - 1
      recent[at] = recent[at + TAPS] = j < n ? x[j]! : 0
      if (piece && j < TAPS - 1) continue
      let s0 = 0
      let s1 = 0
      let s2 = 0
      let s3 = 0
      for (let k = 0; k < TAPS; k++) {
        const v = recent[at + k]!
        s0 += v * h0[k]!
        s1 += v * h1[k]!
        s2 += v * h2[k]!
        s3 += v * h3[k]!
      }
      const m = Math.max(
        Math.abs(recent[at]!),
        Math.abs(s0),
        Math.abs(s1),
        Math.abs(s2),
        Math.abs(s3),
      )
      if (m > max) max = m
    }
  }
  return max
}
