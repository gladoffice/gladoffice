// SPDX-License-Identifier: Apache-2.0
// Wipe out (docs/spec/editors.md, Emphasis and exit animations; docs/spec/motion.md, 2.1):
// covered starting at the side `to` names (the Animate panel's From left), the left by default.
import type { MotionEffect } from '../registry'
import { HIDDEN_FROM } from './wipe'

/** the hidden end state: `to: left` hides from the left edge across to the right */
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
