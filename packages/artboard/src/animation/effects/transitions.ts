// SPDX-License-Identifier: Apache-2.0
// PowerPoint's slide transitions the show plays (docs/spec/editors.md, Transitions), the
// new page's keyframes as the first player had them. Morph outside the show is a fade;
// `random` picks one from the page's seed.
import type { MotionEffect, PptxMapping } from '../registry'
import { blindsTr, checkerboard, newsflash } from './kitsch-transitions'

const transition = (
  id: string,
  keyframes: MotionEffect['keyframes'],
  easing = 'classic',
): MotionEffect => ({
  id,
  kind: 'transition',
  duration: 600,
  easing,
  keyframes,
  reduced: 'fade',
  pptx: { effect: id },
  video: 'the old page is drawn under the new one',
})

export const TRANSITIONS: Record<string, MotionEffect> = {
  fade: transition('fade', () => [{ o: 0, opacity: 0 }]),
  push: transition('push', () => [{ o: 0, xp: 100, yp: 0 }]),
  zoom: transition('zoom', () => [{ o: 0, opacity: 0, scale: 0.92 }]),
  wipe: transition('wipe', () => [
    { o: 0, inset: [0, 100, 0, 0] },
    { o: 1, inset: [0, 0, 0, 0] },
  ]),
  split: transition('split', () => [
    { o: 0, inset: [0, 50, 0, 50] },
    { o: 1, inset: [0, 0, 0, 0] },
  ]),
  circle: transition('circle', () => [
    { o: 0, circle: [0, 50, 50] },
    { o: 1, circle: [75, 50, 50] },
  ]),
  cover: transition('cover', () => [{ o: 0, xp: 100, yp: 0 }]),
  uncover: transition('uncover', () => [
    { o: 0, inset: [0, 0, 0, 100] },
    { o: 1, inset: [0, 0, 0, 0] },
  ]),
  // a dissolve appears in coarse steps, as PowerPoint's speckles do
  dissolve: transition('dissolve', () => [{ o: 0, opacity: 0 }], 'steps(8,end)'),
  // the kitsch family's (docs/spec/motion.md, 3.12 and 9.8)
  checkerboard: {
    ...transition('checkerboard', checkerboard, 'linear'),
    ...kitsch(900, 'dissolve'),
  },
  'blinds-tr': { ...transition('blinds-tr', blindsTr, 'ease-out'), ...kitsch(800, 'wipe') },
  newsflash: { ...transition('newsflash', newsflash, 'ease-out'), ...kitsch(1000, 'zoom') },
}

/** a kitsch transition's own time and PowerPoint's nearest transition (the notice lists it) */
function kitsch(duration: number, nearest: string): { duration: number; pptx: PptxMapping } {
  return { duration, pptx: { effect: nearest, lossy: true } }
}

/** the kitsch transitions: `random` never picks them; exports carry their CSS when used */
export const KITSCH_TRANSITIONS = ['checkerboard', 'blinds-tr', 'newsflash']

/** what `random` picks from */
export const PLAYED_TRANSITIONS = Object.keys(TRANSITIONS).filter(
  (id) => !KITSCH_TRANSITIONS.includes(id),
)
