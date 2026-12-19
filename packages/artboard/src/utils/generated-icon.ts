// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Library icons drawn as SVG data URLs, without the QR encoder, so the colour scheme
// (and the style engine through it) can redraw an icon without carrying QR code.
import type { GeneratedIcon } from '../types'

export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

/** four numbers: what a `viewBox` may be */
export const isViewBox = (v: unknown): v is string =>
  typeof v === 'string' && /^-?\d+(?:\.\d+)?(?: -?\d+(?:\.\d+)?){3}$/.test(v)

/**
 * Paint the duotone layer (elements with `data-accent`): `accent`, or `color` at opacity
 * 0.2 without one; the element's own fill and opacity give way (docs/spec/editors.md, Icons).
 */
export function paintAccent(markup: string, color: string, accent?: string): string {
  return markup.replace(
    /<([a-zA-Z][\w:-]*)((?:\s[^>]*?)?)\sdata-accent(?:="[^"]*")?((?:\s[^>]*?)?)(\/?)>/g,
    (_, tag: string, before: string, after: string, close: string) => {
      const attrs = `${before}${after}`.replace(/\s(?:fill|opacity|fill-opacity)="[^"]*"/g, '')
      const paint = accent ? ` fill="${accent}"` : ` fill="${color}" opacity="0.2"`
      return `<${tag}${attrs}${paint}${close}>`
    },
  )
}

/**
 * An icon's picture. Paint follows the markup: the root strokes Lucide's outlines;
 * Phosphor's markup carries its own fill. `currentColor` becomes the icon's colour.
 */
export function iconSrc(g: GeneratedIcon): string {
  const viewBox = isViewBox(g.viewBox) ? g.viewBox : '0 0 24 24'
  const markup = paintAccent(g.markup, g.color, g.accent).replaceAll('currentColor', g.color)
  return svgDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="${viewBox}" fill="none" stroke="${g.color}" stroke-width="${g.strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${markup}</svg>`,
  )
}
