// SPDX-License-Identifier: Apache-2.0
import type { IconNode } from 'lucide'

/**
 * The animation icon: a figure running with speed lines behind it, drawn the way lucide
 * draws (24 × 24, stroke 2, round caps) for `Icon.svelte`. Sparkles means AI only
 * (docs/spec/editors.md, Animate panel).
 */
export const AnimateIcon: IconNode = [
  ['circle', { cx: '17', cy: '4', r: '2' }],
  ['path', { d: 'm10 11 2-3h3.5l3 3H21' }],
  ['path', { d: 'm15.5 8-3 6' }],
  ['path', { d: 'm12.5 14 4 2.5-.5 4.5' }],
  ['path', { d: 'm12.5 14-2 4H7' }],
  ['path', { d: 'M2 7h5' }],
  ['path', { d: 'M3 11h4' }],
  ['path', { d: 'M2 15h3' }],
]
