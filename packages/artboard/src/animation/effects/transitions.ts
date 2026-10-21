// SPDX-License-Identifier: Apache-2.0
// PowerPoint's slide transitions the show plays (docs/spec/editors.md, Transitions), the
// new page's keyframes as the first player had them. Morph outside the show is a fade;
// `random` picks one from the page's seed.
import type { MotionEffect } from '../registry'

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
}

/** what `random` picks from */
export const PLAYED_TRANSITIONS = Object.keys(TRANSITIONS)
