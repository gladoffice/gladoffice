// SPDX-License-Identifier: Apache-2.0
// Crash zoom (docs/spec/motion.md, 2.4 H and 9.8): the picture punches into its focus (a
// face) inside its own frame in three steps on threes, a blur on each jump, holds, and
// releases to rest.
import type { MotionEffect } from '../registry'
import { r2 } from './humour'
import { num } from './kit'

const FRAME = 125

export const crashZoom: MotionEffect = {
  id: 'crash-zoom',
  kind: 'entrance',
  duration: 1600,
  easing: 'linear',
  fps: 8,
  params: { to: 2.2, fx: 0.5, fy: 0.4, hold: 800 },
  sample: (p, { duration, params, box }) => {
    const t = p * duration
    const frame = Math.floor(t / FRAME + 1e-6)
    // a zoom in only (a zoom out would show the page around it), on a focus in the picture
    const to = Math.max(1, num(params.to, 2.2))
    const release = 3 + Math.round(num(params.hold, 800) / FRAME)
    // 1, three jumps to `to`, held, then two steps back to rest
    const k =
      p >= 1 ? 0 : frame <= 3 ? frame / 3 : frame < release ? 1 : frame === release ? 0.5 : 0
    const s = 1 + (to - 1) * k
    const blur = p < 1 && (frame >= 1 && frame <= 3 ? 4 - frame : frame === release ? 2 : 0)
    const fx = Math.min(1, Math.max(0, num(params.fx, 0.5)))
    const fy = Math.min(1, Math.max(0, num(params.fy, 0.4)))
    const cut = 100 * (1 - 1 / s)
    return {
      opacity: 1,
      scale: r2(s),
      // the focus stays where it is; the clip keeps the picture inside its frame
      x: r2(-(fx - 0.5) * box.width * (s - 1)),
      y: r2(-(fy - 0.5) * box.height * (s - 1)),
      inset: [r2(fy * cut), r2((1 - fx) * cut), r2((1 - fy) * cut), r2(fx * cut)] as [
        number,
        number,
        number,
        number,
      ],
      blur: blur || 0,
    }
  },
  reduced: 'fade',
  pptx: { effect: 'zoom', lossy: true },
  video: 'exact',
}
