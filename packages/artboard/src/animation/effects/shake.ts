// SPDX-License-Identifier: Apache-2.0
// Shake (docs/spec/motion.md, 2.8 and 9.18): four jolts on twos, each the other way and
// smaller (1, 0.75, 0.5, 0.25 of `amount`) with a seeded vertical third, then rest. `page`
// jolts the page instead of the element. Unlike `quake`, it is an impact, not a tremor.
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'
import { pageUnit, r3 } from './units'

const JOLTS = [1, -0.75, 0.5, -0.25]

export const shake: MotionEffect = {
  id: 'shake',
  kind: 'emphasis',
  duration: 330,
  easing: 'linear',
  fps: 12,
  params: { amount: 8, page: false },
  sample: (p, { params, seed, page }) => {
    if (p >= 1) return {}
    const rand = mulberry32(seed)
    const side = rand() < 0.5 ? -1 : 1
    const ups = JOLTS.map(() => (rand() * 2 - 1) / 3)
    const k = Math.min(3, Math.floor(p * 4))
    const a = Math.min(60, Math.abs(num(params.amount, 8))) * pageUnit(page)
    const x = r3(side * JOLTS[k]! * a)
    const y = r3(ups[k]! * Math.abs(JOLTS[k]!) * a)
    if (params.page === true || params.page === 'true') return { shake: [x, y] }
    return { x, y }
  },
  reduced: 'none',
  pptx: lossy('teeter'),
  video: 'exact; with `page`, the page is drawn offset by the frame shake',
}
