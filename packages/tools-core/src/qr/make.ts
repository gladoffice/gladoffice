// SPDX-License-Identifier: Apache-2.0
// QR codes made from text (docs/spec/tools.md, QR code), for the Tools page and the design editor.
import qrcode from 'qrcode-generator'
import { escapeMarkup } from '@gladoffice/platform/escape'

// what every reader takes text for, Chinese and accents too
// (the package's types still name its `stringToBytesFuncs`, which its ES module lacks)
const utf8 = (text: string) => [...new TextEncoder().encode(text)]

/** how much of a code may be covered or dirty: about 7, 15, 25 and 30 percent of it */
export const qrLevels = ['L', 'M', 'Q', 'H'] as const
export type QrLevel = (typeof qrLevels)[number]

/** the most bytes of text the largest code holds at each level */
const BYTES: Record<QrLevel, number> = { L: 2953, M: 2331, Q: 1663, H: 1273 }

export const fitsQr = (text: string, level: QrLevel = 'M'): boolean =>
  utf8(text).length <= BYTES[level]

/** modules of white around a code, as the standard asks */
export const QR_MARGIN = 4

export interface QrShape {
  /** modules across, with the margin */
  size: number
  /** the dark modules as the data of an SVG path, one unit each */
  path: string
}

/** The smallest code that holds `text`; throws when none does (`fitsQr`). */
export function qrShape(text: string, level: QrLevel = 'M', margin = QR_MARGIN): QrShape {
  qrcode.stringToBytes = utf8
  const qr = qrcode(0, level)
  qr.addData(text || ' ', 'Byte')
  qr.make()
  const count = qr.getModuleCount()
  let path = ''
  for (let row = 0; row < count; row++)
    for (let column = 0; column < count; column++)
      if (qr.isDark(row, column)) path += `M${column + margin} ${row + margin}h1v1h-1z`
  return { size: count + margin * 2, path }
}

/** A code as an SVG file, 10 px a module. */
export function qrSvg(
  text: string,
  {
    level,
    margin,
    color = '#000000',
    background = '#ffffff',
  }: { level?: QrLevel; margin?: number; color?: string; background?: string } = {},
): string {
  const { size, path } = qrShape(text, level, margin)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size * 10}" height="${size * 10}" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="${escapeMarkup(background)}"/><path d="${path}" fill="${escapeMarkup(color)}"/></svg>`
}
