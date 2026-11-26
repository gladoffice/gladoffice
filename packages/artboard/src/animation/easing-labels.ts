// SPDX-License-Identifier: Apache-2.0
// The named easings people pick from (animation/easing.ts) with their message keys: the
// keyframe popover and the continuous stage's transition panel. Linear first, as no `ease`.
import type { MessageKey } from '../i18n/en'

export const EASINGS: { id: string; label: MessageKey }[] = [
  { id: '', label: 'Linear|easing' },
  { id: 'settle', label: 'Settle|easing' },
  { id: 'reveal', label: 'Reveal|easing' },
  { id: 'glide', label: 'Glide|easing' },
  { id: 'leave', label: 'Leave|easing' },
  { id: 'overshoot', label: 'Overshoot|easing' },
  { id: 'ink', label: 'Ink|easing' },
  { id: 'classic', label: 'Classic|easing' },
  { id: 'spring-gentle', label: 'Gentle spring|easing' },
  { id: 'spring-bouncy', label: 'Bouncy spring|easing' },
  { id: 'spring-snappy', label: 'Snappy spring|easing' },
]
