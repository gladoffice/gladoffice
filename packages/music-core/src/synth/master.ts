// SPDX-License-Identifier: Apache-2.0
/**
 * The master chain (docs/spec/music.md, Synthesizer › Master and Schema 4: master
 * compression): the gentle bus compressor, then `× driveDb`, `tanh` when the limiter is
 * on, `× gainDb`.
 *
 * The compressor follows the approved reference, `ffmpeg acompressor threshold=-24dB
 * ratio=3 attack=20 release=400 makeup=4dB` then `loudnorm`, at amount `a`: threshold
 * −24 dBFS, ratio `1 + 2a`, a 9 dB soft knee, a stereo-linked RMS detector with ffmpeg's
 * attack and release coefficients, and `12 × (1 − 1/ratio)` dB of makeup (8 dB at 3:1:
 * the reference's 4 dB plus 4 dB standing in for its whole-file loudness stage).
 * The detector state is rounded to a 32-bit float after every sample, so a render that
 * continues from a stored state reproduces a full render exactly.
 */
import { DEFAULT_COMPRESSION, type Master } from '../model'
import { truePeak } from '../true-peak'

const COMPRESSOR = {
  thresholdDb: -24,
  kneeDb: 9,
  attackMs: 20,
  releaseMs: 400,
  /** the input level (dB above the threshold) the makeup restores */
  unityAboveDb: 12,
  /** dBFS: the compressor never lifts a sample above this (it may still lower louder ones) */
  ceilingDb: -1,
} as const

const CEILING = 10 ** (COMPRESSOR.ceilingDb / 20)

/**
 * A sample times the compressor's gain, except that a lift never takes it above the
 * ceiling: the compressor alone never makes a sample clip that did not before.
 */
export function compressed(x: number, gain: number): number {
  const y = x * gain
  if (gain <= 1 || Math.abs(y) <= CEILING) return y
  return Math.sign(x) * Math.max(Math.abs(x), CEILING)
}

const dbToGain = (db: number) => 10 ** (db / 20)

/** A running compressor: `step` returns the gain for one stereo sample. */
class Compressor {
  /** the detector: smoothed power of the linked input, a 32-bit float */
  level = 0
  private readonly attack: number
  private readonly release: number
  private readonly slope: number
  private readonly makeupDb: number
  private readonly makeup: number
  /** the power below which no gain reduction happens (the knee's start) */
  private readonly quiet: number
  /** the power above which the reduction is the full ratio (the knee's end) */
  private readonly loud: number
  private readonly thresholdPower: number

  constructor(amount: number, sampleRate: number) {
    const ratio = 1 + 2 * amount
    this.slope = 1 - 1 / ratio
    this.makeupDb = COMPRESSOR.unityAboveDb * this.slope
    this.makeup = dbToGain(this.makeupDb)
    // ffmpeg's acompressor: the share of the way per sample is 4000 / (ms × rate)
    this.attack = Math.min(1, 4000 / (COMPRESSOR.attackMs * sampleRate))
    this.release = Math.min(1, 4000 / (COMPRESSOR.releaseMs * sampleRate))
    this.quiet = 10 ** ((COMPRESSOR.thresholdDb - COMPRESSOR.kneeDb / 2) / 10)
    this.loud = 10 ** ((COMPRESSOR.thresholdDb + COMPRESSOR.kneeDb / 2) / 10)
    this.thresholdPower = 10 ** (COMPRESSOR.thresholdDb / 10)
  }

  step(left: number, right: number): number {
    const linked = (Math.abs(left) + Math.abs(right)) / 2
    const power = linked * linked
    const level = this.level
    this.level = Math.fround(level + (power - level) * (power > level ? this.attack : this.release))
    if (this.level <= this.quiet) return this.makeup
    // above the knee: makeup × (level / threshold)^(−slope / 2), one power instead of two logs
    if (this.level >= this.loud)
      return this.makeup * (this.level / this.thresholdPower) ** (-this.slope / 2)
    const over = 10 * Math.log10(this.level) - COMPRESSOR.thresholdDb
    const knee = COMPRESSOR.kneeDb
    const reduction =
      2 * over >= knee ? this.slope * over : (this.slope * (over + knee / 2) ** 2) / (2 * knee)
    return dbToGain(this.makeupDb - reduction)
  }
}

/** The compressor amount a master plays with; 0 means the stage is skipped. */
const compressionOf = (master: Master): number => master.compression ?? DEFAULT_COMPRESSION

/** A compressor for the master, or null when it is off. */
export const compressorFor = (master: Master, sampleRate: number): Compressor | null =>
  compressionOf(master) > 0 ? new Compressor(compressionOf(master), sampleRate) : null

/** The stage after the compressor: `× drive`, `tanh` when the limiter is on, `× gain`. */
export function outputStage(master: Master): (x: number) => number {
  const drive = dbToGain(master.driveDb)
  const gain = dbToGain(master.gainDb)
  return master.limiter ? (x) => Math.tanh(x * drive) * gain : (x) => x * drive * gain
}

/**
 * The whole master over two channels in place, the compressor starting at rest at the
 * first sample (the piece's start). With the compressor off this is the schema 3 chain.
 */
export function applyMaster(
  master: Master,
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
): void {
  const compressor = compressorFor(master, sampleRate)
  if (!compressor) {
    // the schema 3 chain, unchanged to the bit
    const drive = dbToGain(master.driveDb)
    const gain = dbToGain(master.gainDb)
    for (const channel of [left, right])
      for (let i = 0; i < channel.length; i++) {
        const x = channel[i]! * drive
        channel[i] = (master.limiter ? Math.tanh(x) : x) * gain
      }
    return
  }
  const out = outputStage(master)
  for (let i = 0; i < left.length; i++) {
    const l = left[i]!
    const r = right[i]!
    const g = compressor.step(l, r)
    left[i] = out(compressed(l, g))
    right[i] = out(compressed(r, g))
  }
}

const LOSSY_CEILING = 10 ** (-1.5 / 20)
const LOSSY_KNEE = 10 ** (-3.5 / 20)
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
