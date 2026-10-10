// SPDX-License-Identifier: Apache-2.0
/**
 * The faces a PDF export embeds (export/pdf.ts): the Office families the app draws in
 * metric-compatible TTF faces (office.ts), and Noto Sans SC for Chinese and Japanese
 * characters in them. Any other family (the web fonts served as WOFF2) has no face here:
 * its text stays in the page picture, in its own look.
 */
import type { FaceChooser, FaceSource } from '@gladoffice/pdf-text'
import notoSC from '@gladoffice/pdf/assets/fonts/NotoSansSC-Regular.ttf?url'
import { OFFICE_FACES } from './office-files'
import { officeFamily } from './office'
import { isDeckFont } from './deck-fonts'

export const pdfFaces: FaceChooser = (style) => {
  const bold = Number(style.fontWeight) >= 600
  const italic = style.fontStyle === 'italic' || style.fontStyle.startsWith('oblique')
  const first = style.fontFamily
    .split(',')[0]!
    .trim()
    .replace(/^["']|["']$/g, '')
  // a deck's own face is drawn in the page picture, never swapped for a substitute
  const key = !isDeckFont(first) && officeFamily(first)
  if (!key) return []
  const face = OFFICE_FACES[key].find(
    ([weight, s]) => weight >= 600 === bold && (s === 'italic') === italic,
  )!
  const cjk: FaceSource = { url: notoSC, bold: false, italic: false }
  return [{ url: face[2], bold, italic }, cjk]
}
