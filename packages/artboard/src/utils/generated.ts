// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { qrSvg } from '@gladoffice/tools-core/qr'
import type { GeneratedIcon, GeneratedImage, GeneratedQr, ImageElement } from '../types'
import { createImage } from './factory'
import { iconSrc, svgDataUrl } from './generated-icon'

export { isViewBox, paintAccent } from './generated-icon'

/**
 * Pictures the editor draws itself (library icons, QR codes). They are stored
 * as SVG data URLs so every renderer and exporter treats them like any image,
 * while `generated` keeps the recipe so they stay editable and recolorable.
 */

/** at level M, with a margin of two modules: the design around it gives the rest */
export const qrSrc = ({ text, color, background }: GeneratedQr): string =>
  svgDataUrl(qrSvg(text, { margin: 2, color, background }))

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
