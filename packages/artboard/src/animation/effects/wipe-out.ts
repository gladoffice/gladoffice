// SPDX-License-Identifier: Apache-2.0
// Wipe out (docs/spec/editors.md, Emphasis and exit animations; docs/spec/motion.md, 2.1):
// covered towards `to`, the left by default.
import type { MotionEffect } from '../registry'
import { HIDDEN_FROM } from './wipe'

/** the side a wipe out leaves the element hidden from: covered towards `to` */
const HIDDEN_TO: Record<string, [number, number, number, number]> = {
  left: HIDDEN_FROM.right!,
  right: HIDDEN_FROM.left!,
  top: HIDDEN_FROM.bottom!,
  bottom: HIDDEN_FROM.top!,
}

export const wipeOut: MotionEffect = {
  id: 'wipe-out',
  kind: 'exit',
  duration: 500,
  easing: 'classic',
  params: { to: 'left' },
  keyframes: ({ params }) => [
    { o: 0, inset: [0, 0, 0, 0] },
    { o: 1, inset: HIDDEN_TO[String(params.to)] ?? HIDDEN_TO.left! },
  ],
  reduced: 'fade',
  pptx: { effect: 'wipeOut', direction: 'left' },
  video: 'exact',
}
