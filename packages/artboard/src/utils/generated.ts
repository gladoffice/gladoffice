// SPDX-License-Identifier: Apache-2.0
// From the design editor (same author as GladOffice); see NOTICE.
import qrcode from 'qrcode-generator'
import type { GeneratedIcon, GeneratedImage, GeneratedQr, ImageElement } from '../types'
import { createImage } from './factory'

/**
 * Pictures the editor draws itself (library icons, QR codes). They are stored
 * as SVG data URLs so every renderer and exporter treats them like any image,
 * while `generated` keeps the recipe so they stay editable and recolorable.
 */

// encode non-ASCII payloads (URLs with accents, CJK names…) as UTF-8
qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8']

function svgDataUrl(svg: string): string {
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
function iconSrc(g: GeneratedIcon): string {
  const viewBox = isViewBox(g.viewBox) ? g.viewBox : '0 0 24 24'
  const markup = paintAccent(g.markup, g.color, g.accent).replaceAll('currentColor', g.color)
  return svgDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="${viewBox}" fill="none" stroke="${g.color}" stroke-width="${g.strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${markup}</svg>`,
  )
}

/** QR modules as one SVG path (1 unit per module, 2-module quiet zone) */
export function qrSrc(g: GeneratedQr): string {
  const qr = qrcode(0, 'M')
  qr.addData(g.text || ' ', 'Byte')
  qr.make()
  const n = qr.getModuleCount()
  const q = 2
  const size = n + q * 2
  let d = ''
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (qr.isDark(row, col)) d += `M${col + q} ${row + q}h1v1h-1z`
    }
  }
  return svgDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size * 10}" height="${size * 10}" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="${g.background}"/><path d="${d}" fill="${g.color}"/></svg>`,
  )
}

function generatedSrc(g: GeneratedImage): string {
  return g.kind === 'icon' ? iconSrc(g) : qrSrc(g)
}

/** Re-render the picture after its recipe changed (in place, immer-safe). */
export function refreshGenerated(el: ImageElement) {
  if (el.generated) el.src = generatedSrc(el.generated)
}

export function createIconImage(
  icon: Omit<GeneratedIcon, 'kind'>,
  partial: Partial<ImageElement> = {},
): ImageElement {
  const generated: GeneratedIcon = { kind: 'icon', ...icon }
  return createImage({
    name: icon.name,
    width: 160,
    height: 160,
    naturalAspect: 1,
    src: iconSrc(generated),
    generated,
    ...partial,
  })
}

export function createQrImage(
  qr: Omit<GeneratedQr, 'kind'>,
  partial: Partial<ImageElement> = {},
): ImageElement {
  const generated: GeneratedQr = { kind: 'qr', ...qr }
  return createImage({
    name: 'QR code',
    width: 240,
    height: 240,
    naturalAspect: 1,
    src: qrSrc(generated),
    generated,
    ...partial,
  })
}
