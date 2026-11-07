// SPDX-License-Identifier: Apache-2.0
// From the design editor (same author as GladOffice); see NOTICE.
import {
  LAYERED_STROKE_KINDS,
  type StrokeKind,
  type StrokeParams,
  type TextAlign,
  type TextElement,
} from '../../types'

export const GHOST_BTN =
  'flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50'

export const STROKE_STYLES = [
  { value: 'solid' as const, label: 'Solid' },
  { value: 'dashed' as const, label: 'Dashed' },
  { value: 'dotted' as const, label: 'Dotted' },
  { value: 'dash-dot' as const, label: 'Dash dot' },
]

/** the Line kind list: a plain stroke and every drawn kind (editors.md, Drawn and compound lines) */
export const LINE_KINDS: { value: StrokeKind | ''; label: string }[] = [
  { value: '', label: 'Plain' },
  { value: 'hand-drawn', label: 'Hand-drawn' },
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

/** a kind picked by hand draws with its own defaults; Plain removes it */
export function setLineKind(
  el: { strokeKind?: StrokeKind; strokeParams?: StrokeParams },
  value: string,
): void {
  if (value) el.strokeKind = value as StrokeKind
  else delete el.strokeKind
  delete el.strokeParams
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
