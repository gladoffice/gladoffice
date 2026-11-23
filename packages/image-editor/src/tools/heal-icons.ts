// SPDX-License-Identifier: Apache-2.0
// The healing group's icons (docs/spec/image-editor.md, Retouch tools › Icons): our own
// drawings in the lucide style (24 × 24, stroke 2), never the stars and sparkles that mean AI
// in this editor. Healing brush is lucide's Bandage (src/vendor/lucide/icons.ts).
import type { IconNode } from '../vendor/lucide/icons'

/** Spot healing brush: a bandage across the corner, a dashed spot beside it */
export const SpotHealIcon: IconNode = [
  ['rect', { x: '1.5', y: '7', width: '15', height: '8', rx: '2', transform: 'rotate(-45 9 11)' }],
  ['path', { d: 'M9 11h.01' }],
  ['circle', { cx: '18', cy: '18', r: '3.5', 'stroke-dasharray': '2 2.5' }],
]

/** Patch: a patch of cloth with its stitching round the inside */
export const PatchIcon: IconNode = [
  ['path', { d: 'M4 6 6 4h12l2 2v12l-2 2H6l-2-2Z' }],
  ['path', { d: 'M8 8h8v8H8Z', 'stroke-dasharray': '2 2', 'stroke-width': '1.5' }],
]

/** Content-aware fill: a dashed frame filled with a pattern */
export const ContentFillIcon: IconNode = [
  ['rect', { x: '3', y: '3', width: '18', height: '18', rx: '1', 'stroke-dasharray': '3 3' }],
  ['path', { d: 'm7 13 6-6' }],
  ['path', { d: 'm7 17 10-10' }],
  ['path', { d: 'm11 17 6-6' }],
]
