// SPDX-License-Identifier: Apache-2.0
// Lamp flicker (docs/spec/motion.md, 9.13; arcanum's candle walk, sillage's candle glow): a
// loop; the opacity eases between seeded levels of 0.91 to 1 every 200–400 ms, with one or
// two seeded gutters a period that dip by `depth` for 300 ms (never closer than 1.5 s).
import type { MotionKeyframe } from '../frame'
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { num } from './kit'
import { r3 } from './kit-gallery'

export const lampFlicker: MotionEffect = {
  id: 'lamp-flicker',
  kind: 'loop',
  duration: 7400,
  easing: 'ease-in-out',
  params: { depth: 0.45 },
  keyframes: ({ params, seed, duration }) => {
    const D = Math.max(1000, duration)
    const rand = mulberry32(seed)
    const depth = Math.min(0.9, Math.max(0, num(params.depth, 0.45)))
    // the gutters: one, or two at least 1.5 s apart, clear of the period's ends
    const gutters = [400 + rand() * (D / 2 - 800)]
    if (D >= 4000 && rand() < 0.6) gutters.push(gutters[0]! + 1500 + rand() * (D / 2 - 1500 - 400))
    const level = () => r3(0.91 + rand() * 0.09)
    const first = level()
    const kf: MotionKeyframe[] = [{ o: 0, opacity: first }]
    let t = 0
    while (t < D - 400) {
      const g = gutters.find((x) => x > t && x <= t + 400)
      if (g !== undefined) {
        const before = kf.at(-1)!.opacity!
        kf.push(
          { o: r3(g / D), opacity: before },
          { o: r3((g + 40) / D), opacity: r3(before - depth) },
          { o: r3((g + 300) / D), opacity: r3(before - depth) },
          { o: r3((g + 420) / D), opacity: before },
        )
        t = g + 420
        continue
      }
      t += 200 + rand() * 200
      if (t < D - 200) kf.push({ o: r3(t / D), opacity: level() })
    }
    kf.push({ o: 1, opacity: first })
    return kf
  },
  reduced: 'none',
  pptx: null,
  video: 'exact',
}
