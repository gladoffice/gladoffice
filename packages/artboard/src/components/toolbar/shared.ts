// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import {
  LAYERED_STROKE_KINDS,
  type StrokeKind,
  type StrokeParams,
  type TextAlign,
  type TextElement,
} from '../../types'

/** the outlined toolbar button; its look is `.ghost-btn` in src/editor.css */
export const GHOST_BTN = 'ghost-btn'

export const STROKE_STYLES = [
  { value: 'solid' as const, label: 'Solid' },
  { value: 'dashed' as const, label: 'Dashed' },
  { value: 'dotted' as const, label: 'Dotted' },
  { value: 'dash-dot' as const, label: 'Dash dot' },
]

/** the Line kind list's two-pass hand-drawn line (design-formatting.md, the two-pass outline) */
const TWO_PASSES = 'hand-drawn:2'

/** the Line kind list: a plain stroke and every drawn kind (editors.md, Drawn and compound lines) */
export const LINE_KINDS: { value: StrokeKind | typeof TWO_PASSES | ''; label: string }[] = [
  { value: '', label: 'Plain' },
  { value: 'hand-drawn', label: 'Hand-drawn' },
  { value: TWO_PASSES, label: 'Hand-drawn, two passes' },
  { value: 'brush', label: 'Brush stroke' },
  { value: 'crayon', label: 'Crayon' },
  { value: 'chalk', label: 'Chalk' },
  { value: 'woodcut', label: 'Woodcut' },
  { value: 'yarn', label: 'Yarn' },
  { value: 'stitch', label: 'Stitch' },
  { value: 'machine-stitch', label: 'Machine stitch' },
  { value: 'sashiko', label: 'Sashiko' },
  { value: 'back-stitch', label: 'Back stitch' },
  { value: 'topstitch', label: 'Topstitch' },
  { value: 'saddle-stitch', label: 'Saddle stitch' },
  { value: 'stem-stitch', label: 'Stem stitch' },
  { value: 'cross-stitch', label: 'Cross stitch' },
  { value: 'blanket-stitch', label: 'Blanket stitch' },
  { value: 'darning', label: 'Darning' },
  { value: 'jute', label: 'Jute twine' },
  { value: 'cotton-cord', label: 'Cotton cord' },
  { value: 'braid', label: 'Braided cord' },
  { value: 'wire', label: 'Wire' },
  { value: 'beads', label: 'Beads' },
  { value: 'chain', label: 'Chain' },
  { value: 'zipper', label: 'Zipper' },
]

/** a realistic kind: its own pattern, so the dash style and compound type do not apply */
export const isLayeredKind = (kind?: StrokeKind) =>
  !!kind && (LAYERED_STROKE_KINDS as readonly string[]).includes(kind)

/** the list's value for an element: its kind, or the two-pass hand-drawn line */
export const lineKindValue = (el: { strokeKind?: StrokeKind; strokePasses?: 2 }): string =>
  el.strokeKind === 'hand-drawn' && el.strokePasses === 2 ? TWO_PASSES : (el.strokeKind ?? '')

/** a kind picked by hand draws with its own defaults (and one pass, unless two); Plain removes it */
export function setLineKind(
  el: { strokeKind?: StrokeKind; strokeParams?: StrokeParams; strokePasses?: 2 },
  value: string,
): void {
  const twice = value === TWO_PASSES
  if (value) el.strokeKind = twice ? 'hand-drawn' : (value as StrokeKind)
  else delete el.strokeKind
  delete el.strokeParams
  if (twice) el.strokePasses = 2
  else delete el.strokePasses
}

/** a setting and its value in one key each, since languages order and join them differently */
export const ALIGN_LABEL: Record<TextAlign, string> = {
  left: 'Text align: left',
  center: 'Text align: center',
  right: 'Text align: right',
  justify: 'Text align: justify',
}
export const VALIGN_LABEL: Record<NonNullable<TextElement['verticalAlign']>, string> = {
  top: 'Vertical align: top',
  middle: 'Vertical align: middle',
  bottom: 'Vertical align: bottom',
}
