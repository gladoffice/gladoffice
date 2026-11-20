// SPDX-License-Identifier: Apache-2.0
import type { IconNode } from '../vendor/lucide/icons'

/**
 * Rotate by angle…'s icon (docs/spec/image-editor.md, Transform): an angle, two rays from a
 * vertex at the bottom left, one along the bottom and one rising at 45° (it fills the square
 * and leaves the arc room at 16 px better than 30° or 60°), with the arc between them, drawn
 * the way lucide draws (24 × 24, stroke 2, round caps and joins) for `Icon.svelte`.
 * GladOffice's own drawing (owner, 2026-11-21).
 */
export const AngleIcon: IconNode = [
  ['path', { d: 'M21 20H3L17 6' }],
  ['path', { d: 'M11 20a8 8 0 0 0-2.34-5.66' }],
]
