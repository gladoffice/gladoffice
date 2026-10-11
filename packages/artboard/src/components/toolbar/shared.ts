// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { TextAlign, TextElement } from '../../types'

export const GHOST_BTN =
  'flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50'

export const STROKE_STYLES = [
  { value: 'solid' as const, label: 'Solid' },
  { value: 'dashed' as const, label: 'Dashed' },
  { value: 'dotted' as const, label: 'Dotted' },
  { value: 'dash-dot' as const, label: 'Dash dot' },
]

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
