// SPDX-License-Identifier: Apache-2.0
// Fire flicker (docs/spec/motion.md, 9.13; forge's firelight): a loop; a seeded periodic
// fbm (forge's three octaves at 1.65, 3.5 and 7.1 cycles a second, each rounded to whole
// cycles a period) wanders between 0.32 and 0.74 and drives the element's brightness
// (±`amount`/2) and a glow in its own colour (that share of `glow` px).
import { fnv1a, mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { num } from './kit'
import { periodic } from './kit-b2'
import { r3 } from './kit-gallery'

/** 1-D value noise with `n` lattice points a period, wrapping: smooth and periodic */
function wrapped(seed: number, n: number, u: number): number {
  const at = (i: number) => mulberry32(fnv1a(`${seed}:${((i % n) + n) % n}`))()
  const x = u * n
  const i = Math.floor(x)
  const f = x - i
  const k = f * f * (3 - 2 * f)
  return at(i) * (1 - k) + at(i + 1) * k
}

export const fireFlicker: MotionEffect = {
  id: 'fire-flicker',
  kind: 'loop',
  duration: 6000,
  easing: 'linear',
  params: { amount: 0.12, glow: 10 },
  keyframes: ({ params, seed, duration }) => {
    const s = Math.max(0.5, duration / 1000)
    const octaves = [1.65, 3.5, 7.1].map((hz) => Math.max(1, Math.round(hz * s)))
    const amount = Math.min(0.3, Math.max(0, num(params.amount, 0.12)))
    const glow = Math.max(0, num(params.glow, 10))
    const n = Math.min(240, Math.max(24, Math.round(s * 30)))
    return periodic(n, 0, (u) => {
      const fbm =
        0.55 * wrapped(seed, octaves[0]!, u) +
        0.3 * wrapped(seed + 1, octaves[1]!, u) +
        0.15 * wrapped(seed + 2, octaves[2]!, u)
      const L = Math.min(0.74, Math.max(0.32, 0.32 + 0.42 * fbm))
      return { bright: r3(1 + (amount * (L - 0.53)) / 0.42), glow: r3(glow * L) }
    })
  },
  reduced: 'none',
  pptx: null,
  video: 'exact',
}
