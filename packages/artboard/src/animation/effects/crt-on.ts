// SPDX-License-Identifier: Apache-2.0
// CRT on (docs/spec/motion.md, 2.7 and 9.17): an old screen switching on. A bright dot opens
// to a horizontal line, the line to the full screen, the brightness falling from 3 to its
// own; faint scanlines (an overlay, `scanlines` % black) fade out over the last 30 %.
import type { MotionEffect } from '../registry'
import { num } from './kit'

export const crtOn: MotionEffect = {
  id: 'crt-on',
  kind: 'entrance',
  duration: 700,
  easing: 'settle',
  params: { scanlines: 8 },
  keyframes: () => [
    { o: 0, opacity: 0, sx: 0.02, sy: 0.006, bright: 3 },
    { o: 0.06, opacity: 1 },
    { o: 0.3, sx: 1, sy: 0.006, bright: 3 },
    { o: 0.65, sy: 1, bright: 1.6 },
    { o: 1, sx: 1, sy: 1, bright: 1 },
  ],
  runtime: ({ params }) => {
    const a = Math.max(0, Math.min(60, num(params.scanlines, 8))) / 100
    if (!a) return {}
    return {
      ov: [
        {
          st: `inset:0;background:repeating-linear-gradient(0deg,rgba(0,0,0,${a}) 0 1px,transparent 1px 3px)`,
          kf: [
            { offset: 0, opacity: 1 },
            { offset: 0.7, opacity: 1 },
            { offset: 1, opacity: 0 },
          ],
        },
      ],
    }
  },
  reduced: 'fade',
  // PowerPoint's Split opens sideways, not from a line: a zoom
  pptx: { effect: 'zoom', lossy: true },
  video: 'the scanlines are an overlay: drawn from the player frame by frame',
}
