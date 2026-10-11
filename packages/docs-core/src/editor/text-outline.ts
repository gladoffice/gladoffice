// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Modified by GladOffice.
import type { TextOutline } from '@gladoffice/docx-engine'
import { hexColor } from './text-color'

/** CSS value for a w14:textOutline stroke (`-webkit-text-stroke`) */
export function textOutlineCssValue(o: TextOutline): string {
  const n = parseInt(o.color, 16)
  const color =
    o.alpha !== undefined && o.alpha < 1
      ? `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${o.alpha})`
      : `#${o.color}`
  return `${o.widthPt}pt ${color}`
}

export function textOutlineDecl(o: TextOutline): string {
  return `-webkit-text-stroke:${textOutlineCssValue(o)}`
}

export function parseTextOutlineAttr(raw: string): TextOutline | undefined {
  try {
    const o = JSON.parse(raw) as Partial<TextOutline>
    // the values reach inline styles: hex colour, finite numbers only
    const color = hexColor(o.color)
    if (!color || typeof o.widthPt !== 'number' || !Number.isFinite(o.widthPt)) return undefined
    const alpha = typeof o.alpha === 'number' && Number.isFinite(o.alpha) ? o.alpha : undefined
    return { color, widthPt: o.widthPt, ...(alpha !== undefined ? { alpha } : {}) }
  } catch {
    return undefined
  }
}
