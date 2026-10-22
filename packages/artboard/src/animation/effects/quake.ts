// SPDX-License-Identifier: Apache-2.0
// Quake (docs/spec/motion.md, 9.13; temblor's page shake): a short high buzz (the P wave:
// 9.5 and 11.2 Hz) and, `lag` later, the big rolling sway (the S wave: 2.3 and 3.15 Hz with
// a 1.65 Hz turn), each a quick attack and an exponential decay, tapered to rest by the
// end. `page` shakes the page instead of the element. Unlike the humour `shake` (four
// jolts), it rises and dies away like a real tremor.
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { num } from './kit'
import { r3 } from './kit-gallery'
import { pageUnit } from './units'

const TAU = 2 * Math.PI

/** an attack-decay envelope (time constants in s) scaled to peak at 1 */
function envelope(t: number, attack: number, decay: number): number {
  const peak = attack * Math.log(1 + decay / attack)
  const at = (s: number) => (1 - Math.exp(-s / attack)) * Math.exp(-s / decay)
  return at(t) / at(peak)
}

export const quake: MotionEffect = {
  id: 'quake',
  kind: 'emphasis',
  duration: 2400,
  easing: 'linear',
  params: { amount: 14, lag: 0.15, page: false },
  sample: (p, { duration, params, seed, page }) => {
    const D = Math.max(1, duration) / 1000
    const t = p * D
    const A = num(params.amount, 14) * pageUnit(page)
    const lag = Math.min(0.6, Math.max(0, num(params.lag, 0.15))) * D
    const phase = mulberry32(seed)() * TAU
    // P: attack 0.1 s, decay a fifth of the run
    const envP = envelope(t, 0.1, 0.2 * D)
    let y = 0.12 * A * envP * Math.sin(TAU * 9.5 * t)
    let x = 0.06 * A * envP * Math.sin(TAU * 11.2 * t + 0.9)
    let rot = 0
    const ts = t - lag
    if (ts > 0) {
      // S: attack 0.28 s, decay a third of what is left
      const envS = envelope(ts, 0.28, 0.3 * (D - lag))
      const a = A * envS
      x += a * Math.sin(TAU * 2.3 * ts + phase)
      y += 0.72 * a * Math.sin(TAU * 3.15 * ts + 1.4)
      rot = (0.09 * a * Math.sin(TAU * 1.65 * ts)) / Math.max(1, pageUnit(page))
    }
    // the last 15 % of the run brings it to rest
    const left = (1 - p) / 0.15
    const taper = p >= 1 ? 0 : left >= 1 ? 1 : left * left * (3 - 2 * left)
    if (params.page === true || params.page === 'true')
      return { shake: [r3(x * taper), r3(y * taper)] }
    return { x: r3(x * taper), y: r3(y * taper), rotate: r3(rot * taper) }
  },
  reduced: 'none',
  pptx: { effect: 'teeter', lossy: true },
  video: 'the page is drawn offset by the frame shake (with `page`)',
}
