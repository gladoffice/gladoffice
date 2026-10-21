// SPDX-License-Identifier: Apache-2.0
// What the humour effects share (docs/spec/motion.md, 3.12 and 9.8): seeded numbers,
// rounding that keeps compiled timelines small, held frames for stop-motion pieces and
// the 5 s stop of their loops.
import { springAt, SPRINGS } from '../easing'
import type { MotionFrame, MotionKeyframe } from '../frame'
import { fnv1a, mulberry32 } from '../random'

/** humour loops stop after 5 s; livestream templates write `stop: 0` (9.5) */
export const STOP = 5000

/** a seeded generator for one part of an element's effect */
export const rng = (seed: number, salt: string | number = 0) => mulberry32(fnv1a(`${seed}:${salt}`))

/** rounded to 0.01 */
export const r2 = (n: number) => Math.round(n * 100) / 100

export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** ease out (cubic) */
export const out3 = (q: number) => 1 - (1 - clamp(q, 0, 1)) ** 3

/** a hair before `o`, so a value can jump there in keyframes that interpolate */
export const EPS = 0.0005

/**
 * Keyframes that hold each frame until the next (stop-motion pieces): `frames[i]` from
 * `i / n` of the run, the last held to the end.
 */
export function held(frames: MotionFrame[], n = frames.length): MotionKeyframe[] {
  const out: MotionKeyframe[] = []
  frames.forEach((f, i) => {
    out.push({ ...f, o: r2v(i / n) })
    out.push({ ...f, o: r2v(Math.min(1, (i + 1) / n) - EPS) })
  })
  out[out.length - 1]!.o = 1
  return out
}

/** offsets rounded finely enough for held frames */
const r2v = (o: number) => Math.round(o * 1e5) / 1e5

const BOUNCY = SPRINGS['spring-bouncy']
const DECAY = BOUNCY.damping * BOUNCY.omega
const TURN = BOUNCY.omega * Math.sqrt(1 - BOUNCY.damping ** 2)
/** the bouncy spring first reaches rest here (s), then every half turn */
const FIRST = (Math.PI - Math.atan(TURN / DECAY)) / TURN

/**
 * A drop that bounces off its line, never through it (tier drop, WordArt): at `s` seconds
 * of the bouncy spring, how far it is off the line (1 at the start) and how squashed it
 * is (squash and stretch, 1.4): squashed for 0.1 s after each landing, less each time.
 */
export function bounce(s: number): { off: number; squash: number } {
  const off = Math.abs(1 - springAt(BOUNCY, s))
  const k = Math.floor((s - FIRST) / (Math.PI / TURN))
  const landed = FIRST + Math.max(0, k) * (Math.PI / TURN)
  const since = s - landed
  const squash =
    s >= FIRST && since < 0.1 ? 1 - 0.5 * Math.exp(-DECAY * landed) * (1 - since / 0.1) : 1
  return { off, squash }
}
