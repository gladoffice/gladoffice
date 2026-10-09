// SPDX-License-Identifier: Apache-2.0
// One fixed design scale (docs/spec/pptx-mapping.md, Decisions 1): 6350 EMU per
// artboard px, so 16:9 is 1920 × 1080 and 1 pt is 2 px.
export const EMU_PER_PX = 6350

export const emu = (px: number) => Math.round(px * EMU_PER_PX)
export const ptFromPx = (px: number) => px / 2

/** `#rgb`, `#rrggbb` or `#rrggbbaa` (any case) → `#RRGGBB(AA)`; anything else is null. */
export function hexColor(css: string): string | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(css.trim())
  if (!m) return null
  const hex = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join('') : m[1]!
  return `#${hex.toUpperCase()}`
}

/** CSS linear-gradient degrees (0 = to top) → OOXML 1/60000° (0 = left to right). */
export const ooxmlAngle = (css: number) => Math.round((((css - 90) % 360) + 360) % 360) * 60000
