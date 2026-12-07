// SPDX-License-Identifier: Apache-2.0
import type { DocTheme, Shadow, TextElement, ThemeColorSlot } from '../types'
import { mixColors } from '../utils/color'
import { styleWhole } from './runs'

/**
 * WordArt styles (docs/spec/editors.md, WordArt): PowerPoint's gallery as the fill,
 * outline and shadow combinations text boxes can carry, in the deck's theme colours.
 */

interface WordArtPreset {
  fill: ThemeColorSlot
  /** the outline's colour slot, and a shade towards black (0–1) */
  outline?: { slot: ThemeColorSlot; shade?: number }
  /** a lighter fill: a tint towards white (0–1) */
  tint?: number
  shadow?: 'outer' | 'soft' | 'perspective'
}

export const WORDART: readonly WordArtPreset[] = [
  { fill: 'dk1', shadow: 'outer' },
  { fill: 'accent1', shadow: 'outer' },
  { fill: 'accent2', outline: { slot: 'accent2', shade: 0.25 } },
  { fill: 'lt1', outline: { slot: 'accent1' }, shadow: 'outer' },
  { fill: 'accent4', outline: { slot: 'accent4', shade: 0.4 } },
  { fill: 'lt1', outline: { slot: 'dk1' } },
  { fill: 'accent1', outline: { slot: 'lt1' }, shadow: 'soft' },
  { fill: 'accent4', outline: { slot: 'accent2', shade: 0.2 }, shadow: 'outer' },
  { fill: 'dk2', tint: 0.6, outline: { slot: 'dk2' } },
  { fill: 'dk1', outline: { slot: 'lt1' }, shadow: 'soft' },
  { fill: 'accent6', outline: { slot: 'accent6', shade: 0.5 } },
  { fill: 'accent5', outline: { slot: 'lt1' }, shadow: 'perspective' },
]

/** what a WordArt style sets on a text box */
type WordArtLook = Pick<TextElement, 'color' | 'strokeColor' | 'strokeWidth' | 'shadow'>

const r2 = (v: number) => Math.round(v * 100) / 100

/** a preset in the theme's colours for text `fontSize` px (outline and shadow follow the size) */
export function wordArtLook(index: number, theme: DocTheme, fontSize: number): WordArtLook {
  const p = WORDART[index]!
  const c = theme.colors
  const color = p.tint ? mixColors(c[p.fill], '#ffffff', p.tint) : c[p.fill]
  const look: WordArtLook = { color }
  if (p.outline) {
    const base = c[p.outline.slot]
    look.strokeColor = p.outline.shade ? mixColors(base, '#000000', p.outline.shade) : base
    look.strokeWidth = r2(Math.max(1, fontSize / 48))
  }
  const k = fontSize / 72
  const shadows: Record<NonNullable<WordArtPreset['shadow']>, Shadow> = {
    outer: { x: r2(3 * k), y: r2(3 * k), blur: r2(4 * k), color: '#00000066' },
    soft: { x: 0, y: r2(4 * k), blur: r2(10 * k), color: '#00000080' },
    perspective: {
      x: 0,
      y: r2(4 * k),
      blur: r2(6 * k),
      color: '#00000040',
      sy: -0.3,
      kx: -20,
    },
  }
  if (p.shadow) look.shadow = shadows[p.shadow]
  return look
}

/** WordArt › Transform: warp the text to a preset (null: straight again) */
export function setWarp(el: TextElement, preset: string | null): void {
  if (preset) {
    el.warp = { preset }
    // a warped box's text fills the box
    el.autoHeight = false
  } else delete el.warp
}

/** Apply a look to the whole box: its colour replaces the runs' own, the rest is the box's. */
export function applyWordArt(el: TextElement, look: WordArtLook): void {
  styleWhole(el, { color: look.color })
  for (const k of ['strokeColor', 'strokeWidth', 'shadow'] as const) {
    if (look[k] === undefined) delete el[k]
    else Object.assign(el, { [k]: look[k] })
  }
}
