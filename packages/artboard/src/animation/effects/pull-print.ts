// SPDX-License-Identifier: Apache-2.0
// Pull print (docs/spec/motion.md, 2.7 and 9.17): a sheet is laid on the block and pulled
// off. A paper overlay settles over the element in the first 20 %; the element shows
// mirrored through it (the inked block), the sheet goes opaque and the element turns the
// right way under it; then the sheet peels off from its top edge towards the viewer.
import { isPlainColor } from '../../text/runs'
import type { MotionEffect } from '../registry'
import { cssOf } from './kit-sig'

/** when the sheet is opaque and the element turns under it, and when the peel starts */
const OPAQUE = 0.46
const TURN = 0.5
const PEEL = 0.56

export const pullPrint: MotionEffect = {
  id: 'pull-print',
  kind: 'entrance',
  duration: 1400,
  easing: 'linear',
  params: { paper: '#f3eee3' },
  // the sheet takes the element's outline (9.20)
  outline: true,
  keyframes: () => [
    { o: 0, opacity: 0, sx: -1, bright: 0.85 },
    { o: 0.2, opacity: 0 },
    { o: 0.28, opacity: 1 },
    { o: OPAQUE, sx: -1, bright: 0.85 },
    { o: TURN, sx: 1, bright: 1 },
  ],
  runtime: ({ params, box, clip }) => {
    const paper = isPlainColor(params.paper) ? String(params.paper) : '#f3eee3'
    const pz = Math.round(3 * Math.max(box.width, box.height, 1))
    const at = (y: number, deg: number) =>
      `perspective(${pz}px) translateY(${y}%) rotateX(${deg}deg)`
    return {
      ov: [
        {
          st: `inset:0;background:${paper};transform-origin:50% 0;box-shadow:0 2px 10px rgba(0,0,0,.25)${clip ? `;clip-path:${clip}` : ''}`,
          kf: [
            { offset: 0, opacity: 0, transform: at(-4, 0), easing: cssOf('settle') },
            { offset: 0.2, opacity: 0.8, transform: at(0, 0) },
            { offset: OPAQUE - 0.04, opacity: 0.8, transform: at(0, 0) },
            { offset: OPAQUE, opacity: 1, transform: at(0, 0) },
            { offset: PEEL, opacity: 1, transform: at(0, 0), easing: cssOf('glide') },
            { offset: 0.94, opacity: 1, transform: at(0, -85) },
            { offset: 1, opacity: 0, transform: at(0, -88) },
          ],
        },
      ],
    }
  },
  reduced: 'fade',
  pptx: { effect: 'wipe', direction: 'bottom', lossy: true },
  video: 'the sheet is an overlay: drawn from the player frame by frame',
}
