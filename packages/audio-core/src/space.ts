// SPDX-License-Identifier: Apache-2.0
/**
 * Reverb and echo (docs/spec/audio.md, More effects › Reverb and echo), offline on a
 * selection's channels. The reverb is a Freeverb-style network (Jezar's public-domain
 * design, written here from its description): eight feedback combs with damping in
 * parallel, then four allpasses in series, per channel, the right channel's delays a
 * little longer for width. No impulse responses. Loaded with the first batch that needs it.
 */
import type { Channels } from './model'

/** Freeverb's delays in frames at 44.1 kHz */
const COMBS = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617]
const ALLPASSES = [556, 441, 341, 225]
const SPREAD = 23
const INPUT_GAIN = 0.015
/** the wet signal's scale, so 100 % mix is about as loud as the dry sound */
const WET_SCALE = 3

interface ReverbSettings {
  /** 0–1: how long the tail lasts */
  roomSize: number
  /** 0–1: how fast the highs die away in the tail */
  damping: number
  /** 0–1: the wet share; 0 leaves the sound, 1 is the reverb alone */
  mix: number
}

function reverbChannel(
  input: Float32Array,
  rate: number,
  spread: number,
  feedback: number,
  damp: number,
): Float32Array {
  const scale = rate / 44100
  const out = new Float32Array(input.length)
  const combs = COMBS.map((d) => ({
    buf: new Float32Array(Math.max(1, Math.round((d + spread) * scale))),
    at: 0,
    store: 0,
  }))
  const passes = ALLPASSES.map((d) => ({
    buf: new Float32Array(Math.max(1, Math.round((d + spread) * scale))),
    at: 0,
  }))
  for (let i = 0; i < input.length; i++) {
    const x = input[i]! * INPUT_GAIN
    let sum = 0
    for (const comb of combs) {
      const y = comb.buf[comb.at]!
      comb.store = y * (1 - damp) + comb.store * damp
      comb.buf[comb.at] = x + comb.store * feedback
      if (++comb.at === comb.buf.length) comb.at = 0
      sum += y
    }
    for (const pass of passes) {
      const b = pass.buf[pass.at]!
      pass.buf[pass.at] = sum + b * 0.5
      sum = b - sum
      if (++pass.at === pass.buf.length) pass.at = 0
    }
    out[i] = sum
  }
  return out
}

/** the range with its reverb; the tail stops at the range's end */
export function reverb(channels: Channels, rate: number, s: ReverbSettings): Channels {
  const feedback = 0.7 + 0.28 * Math.min(1, Math.max(0, s.roomSize))
  const damp = 0.4 * Math.min(1, Math.max(0, s.damping))
  const length = channels[0]?.length ?? 0
  // every channel hears the mono sum, as Freeverb's two outputs do
  const mono = new Float32Array(length)
  for (const c of channels) for (let i = 0; i < length; i++) mono[i]! += c[i]! / channels.length
  const wet = channels.map((_, ch) =>
    reverbChannel(mono, rate, ch % 2 ? SPREAD : 0, feedback, damp),
  )
  const dry = 1 - s.mix
  const gain = s.mix * WET_SCALE
  channels.forEach((c, ch) => {
    const w = wet[ch]!
    for (let i = 0; i < length; i++) c[i] = c[i]! * dry + w[i]! * gain
  })
  return channels
}

interface EchoSettings {
  /** seconds between repeats */
  delay: number
  /** 0–0.95: each repeat's level against the one before */
  decay: number
}

/** each sample comes back after `delay`, `decay` as loud each time, within the range */
export function echo(channels: Channels, rate: number, s: EchoSettings): Channels {
  const d = Math.max(1, Math.round(s.delay * rate))
  for (const c of channels) for (let i = d; i < c.length; i++) c[i]! += c[i - d]! * s.decay
  return channels
}
