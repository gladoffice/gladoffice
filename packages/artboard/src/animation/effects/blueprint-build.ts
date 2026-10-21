// SPDX-License-Identifier: Apache-2.0
// Blueprint build (docs/spec/motion.md, 2.7 and 9.9): a hairline grid appears, construction
// lines draw past the element's edges, then the drawing fills in and the construction
// fades away.
import type { MotionEffect } from '../registry'
import { wipeFrom } from './kit'

/** the construction's colour: blueprint blue, translucent */
const INK = 'rgba(60,110,190,.6)'
const GRID = 'rgba(60,110,190,.25)'

export const blueprintBuild: MotionEffect = {
  id: 'blueprint-build',
  kind: 'entrance',
  duration: 1600,
  easing: 'settle',
  keyframes: ({ duration }) => {
    // the fill takes the last 400 ms
    const fill = Math.max(0.5, 1 - 400 / Math.max(1, duration))
    return [
      { o: 0, opacity: 0 },
      { o: fill, opacity: 0 },
      { o: 1, opacity: 1 },
    ]
  },
  runtime: ({ box, duration }) => {
    const D = Math.max(1, duration)
    const grid = Math.min(0.4, 600 / D)
    const lines = Math.min(0.85, (600 + 900) / D)
    const at = (x: number, y: number, w: number, h: number) =>
      `left:${Math.round(x)}px;top:${Math.round(y)}px;width:${Math.round(w)}px;height:${Math.round(h)}px;`
    const fade = (a: number) => [
      { offset: a, opacity: 1 },
      { offset: 0.85, opacity: 1 },
      { offset: 1, opacity: 0 },
    ]
    const ext = 0.06
    const line = (x: number, y: number, w: number, h: number, scale: string) => ({
      st: at(x, y, w, h) + `background:${INK};transform-origin:0 0`,
      out: true as const,
      kf: [
        { offset: 0, transform: `${scale}(0)`, opacity: 1 },
        {
          offset: grid,
          transform: `${scale}(0)`,
          opacity: 1,
          easing: 'cubic-bezier(0.65,0,0.35,1)',
        },
        { offset: lines, transform: `${scale}(1)`, opacity: 1 },
        ...fade(lines).slice(1),
      ],
    })
    const { x, y, width: w, height: h } = box
    return {
      ov: [
        {
          st:
            at(x, y, w, h) +
            `background-image:linear-gradient(${GRID} 1px,transparent 1px),linear-gradient(90deg,${GRID} 1px,transparent 1px);background-size:24px 24px`,
          out: true,
          kf: [{ offset: 0, opacity: 0 }, ...fade(grid)],
        },
        line(x - w * ext, y, w * (1 + 2 * ext), 1, 'scaleX'),
        line(x - w * ext, y + h - 1, w * (1 + 2 * ext), 1, 'scaleX'),
        line(x, y - h * ext, 1, h * (1 + 2 * ext), 'scaleY'),
        line(x + w - 1, y - h * ext, 1, h * (1 + 2 * ext), 'scaleY'),
      ],
    }
  },
  reduced: 'fade',
  pptx: wipeFrom(),
  video: 'exact',
}
