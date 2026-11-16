// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { dkColor } from './dark-page'

/** Word's automatic text colour resolves to the paper ink (the var already flips on the dark page) */
const AUTO_INK_CSS = 'var(--docs-paper-ink)'

/** A modeled colour as six hex digits (no '#'), or null for anything else: colours
 *  from documents and clipboard payloads reach inline styles only in this form. */
export function hexColor(value: unknown): string | null {
  return typeof value === 'string' && /^[0-9A-Fa-f]{6}$/.test(value) ? value : null
}

/** CSS colour of six hex digits (no '#') with an optional alpha 0-1: `rgba()` when
 *  translucent, else `#rrggbb` (text outlines and glows) */
export function hexAlphaCss(hex: string, alpha: number | undefined): string {
  const n = parseInt(hex, 16)
  return alpha !== undefined && alpha < 1
    ? `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
    : `#${hex}`
}

/** CSS color value for a modeled run/style colour (hex without '#', or 'auto');
 *  anything else draws in the automatic ink */
export function textColorValue(color: string): string {
  const hex = hexColor(color)
  return hex ? `#${hex}` : AUTO_INK_CSS
}

/** `color` declaration plus the dark-page twin for authored hex (auto needs none) */
export function textColorDecls(color: string): string[] {
  if (color === 'auto') return [`color:${AUTO_INK_CSS}`]
  const hex = hexColor(color)
  return hex ? [`color:#${hex}`, dkColor(hex)] : []
}
