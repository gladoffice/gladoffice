// SPDX-License-Identifier: Apache-2.0
/**
 * What the sound ops do to a sound before it is placed (docs/spec/sound-effects.md, Placed
 * and synthesized sounds › Placement fields): the seeded variation, the pan law and the
 * reverb send. Loaded with `./sound-place`.
 */
import { canonicalJson } from '@gladoffice/platform/op-catalog'
import { hash32, mulberry32 } from '@gladoffice/music-core/synth/prng'
import type { Channels } from './model'

/** the op's seed: its own, else hash32 of its canonical JSON without `seed` */
export function seedOf(op: Record<string, unknown>): number {
  if (typeof op.seed === 'number') return op.seed >>> 0
  const { seed: _, ...rest } = op
  return hash32(canonicalJson(rest))
}

export interface Variation {
  db: number
  cents: number
  pan: number
}

/** `vary` v: ±2·v dB, ±40·v cents, ±0.15·v pan, from mulberry32(hash32("vary", seed)) */
export function variation(vary: number, seed: number): Variation {
  if (!(vary > 0)) return { db: 0, cents: 0, pan: 0 }
  const rng = mulberry32(hash32('vary', seed))
  const u = () => rng.next() * 2 - 1
  const db = 2 * vary * u()
  const cents = 40 * vary * u()
  const pan = 0.15 * vary * u()
  return { db, cents, pan }
}

/** the far side's gain at pan `p`: √2·cos((|p| + 1)·π/4); the near side keeps 1 */
export const farGain = (p: number) =>
  Math.abs(p) >= 1 ? 0 : Math.SQRT2 * Math.cos(((Math.abs(p) + 1) * Math.PI) / 4)

/** a mono sound on two channels at pan `p` (−1 left to 1 right) */
export function panned(mono: Float32Array, p: number): Channels {
  const far = farGain(p)
  const left = p > 0 ? far : 1
  const right = p < 0 ? far : 1
  return [mono.map((x) => x * left), mono.map((x) => x * right)]
}

/** how much longer a sound with a reverb send gets, s */
export const TAIL_SECONDS = 1.5
const TAIL_FADE = 0.1
/** the fixed room */
const ROOM = { roomSize: 0.6, damping: 0.4, mix: 1 }

type Reverb = typeof import('./space').reverb

/**
 * The dry channels (one, heard on every channel, or one per channel) TAIL_SECONDS longer,
 * with `send` × the room's reverb of their mono sum added, and a fade at the new end.
 */
export function withReverb(
  dry: Channels,
  mono: Float32Array,
  channelCount: number,
  rate: number,
  send: number,
  reverb: Reverb,
): Channels {
  const length = mono.length + Math.round(TAIL_SECONDS * rate)
  const input = Array.from({ length: channelCount }, () => {
    const c = new Float32Array(length)
    c.set(mono)
    return c
  })
  const wet = reverb(input, rate, ROOM)
  const fade = Math.min(length, Math.round(TAIL_FADE * rate))
  return wet.map((w, ch) => {
    const out = new Float32Array(length)
    out.set(dry[Math.min(ch, dry.length - 1)]!)
    for (let i = 0; i < length; i++) out[i] = out[i]! + w[i]! * send
    for (let j = 0; j < fade; j++) {
      const i = length - 1 - j
      out[i] = out[i]! * (0.5 - 0.5 * Math.cos((Math.PI * j) / fade))
    }
    return out
  })
}
