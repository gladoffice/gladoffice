// SPDX-License-Identifier: Apache-2.0
// The Text options the text pack adds (docs/spec/image-editor.md, Full image editor →
// Text): orientation, stroke and shadow, kept in the editor's `TextBox.extra`.

export interface TextExtra {
  vertical: boolean
  /** px, 0–250 (Photoshop's largest stroke, so a stroke scaled up keeps its width in a PSD); 0 draws no stroke */
  strokeWidth: number
  strokeColor: string
  shadow: boolean
  /** px */
  shadowX: number
  shadowY: number
  shadowBlur: number
  shadowColor: string
  /** 0–100 */
  shadowOpacity: number
}

export const textDefaults: TextExtra = {
  vertical: false,
  strokeWidth: 0,
  strokeColor: '#ffffff',
  shadow: false,
  shadowX: 4,
  shadowY: 4,
  shadowBlur: 4,
  shadowColor: '#000000',
  shadowOpacity: 50,
}

/** the live text box's style for vertical text: the box's right edge stays at the click (it
 * grows with its text, one column a line, as the horizontal box grows one line a line) */
export const VERTICAL_CSS =
  'writing-mode: vertical-rl; text-orientation: mixed; transform: translateX(-100%)'

const num = (value: unknown, fallback: number, min: number, max: number): number => {
  const n = Number(value)
  return Number.isFinite(n) && value !== null && value !== ''
    ? Math.min(max, Math.max(min, n))
    : fallback
}

/** the extra settings of a text box, with defaults for what is missing and numbers in range */
export function textExtra(extra: Record<string, unknown>): TextExtra {
  const e = { ...textDefaults, ...extra } as TextExtra
  return {
    ...e,
    vertical: e.vertical === true,
    shadow: e.shadow === true,
    strokeWidth: num(e.strokeWidth, 0, 0, 250),
    shadowX: num(e.shadowX, 0, -1000, 1000),
    shadowY: num(e.shadowY, 0, -1000, 1000),
    shadowBlur: num(e.shadowBlur, 0, 0, 250),
    shadowOpacity: num(e.shadowOpacity, 100, 0, 100),
  }
}

/** a text box with these Text options, its live box vertical when they are */
export const textBoxOf = (extra: Record<string, unknown>) => ({
  extra,
  css: extra.vertical === true ? VERTICAL_CSS : '',
})

/** whether the text needs more than plain horizontal drawing */
export const hasEffects = (e: TextExtra): boolean => e.vertical || e.strokeWidth > 0 || e.shadow
