// SPDX-License-Identifier: Apache-2.0
/**
 * The faces Export PDF embeds (docs/spec/editors.md, Sheets, Formats and output): the
 * app's own TTF files, fetched from our origin only when a page needs them. A sheet
 * font the app does not ship maps to its metric-compatible face (Calibri and Aptos →
 * Carlito, Arial → Liberation Sans, Times New Roman → Liberation Serif, Cambria →
 * Caladea, Courier New → Liberation Mono); Noto Sans SC draws the CJK text.
 */
import carlito from '@gladoffice/ui/fonts/Carlito-Regular.ttf?url'
import carlitoBold from '@gladoffice/ui/fonts/Carlito-Bold.ttf?url'
import carlitoItalic from '@gladoffice/ui/fonts/Carlito-Italic.ttf?url'
import carlitoBoldItalic from '@gladoffice/ui/fonts/Carlito-BoldItalic.ttf?url'
// the same files the Docs and PDF editors serve (one copy in the build)
import sans from '@gladoffice/docs/src/renderer/fonts/LiberationSans-Regular.ttf?url'
import sansBold from '@gladoffice/docs/src/renderer/fonts/LiberationSans-Bold.ttf?url'
import sansItalic from '@gladoffice/docs/src/renderer/fonts/LiberationSans-Italic.ttf?url'
import sansBoldItalic from '@gladoffice/docs/src/renderer/fonts/LiberationSans-BoldItalic.ttf?url'
import serif from '@gladoffice/docs/src/renderer/fonts/LiberationSerif-Regular.ttf?url'
import serifBold from '@gladoffice/docs/src/renderer/fonts/LiberationSerif-Bold.ttf?url'
import serifItalic from '@gladoffice/docs/src/renderer/fonts/LiberationSerif-Italic.ttf?url'
import serifBoldItalic from '@gladoffice/docs/src/renderer/fonts/LiberationSerif-BoldItalic.ttf?url'
import mono from '@gladoffice/docs/src/renderer/fonts/LiberationMono-Regular.ttf?url'
import monoBold from '@gladoffice/docs/src/renderer/fonts/LiberationMono-Bold.ttf?url'
import monoItalic from '@gladoffice/docs/src/renderer/fonts/LiberationMono-Italic.ttf?url'
import monoBoldItalic from '@gladoffice/docs/src/renderer/fonts/LiberationMono-BoldItalic.ttf?url'
import caladea from '@gladoffice/docs/src/renderer/fonts/Caladea-Regular.ttf?url'
import caladeaBold from '@gladoffice/docs/src/renderer/fonts/Caladea-Bold.ttf?url'
import caladeaItalic from '@gladoffice/docs/src/renderer/fonts/Caladea-Italic.ttf?url'
import caladeaBoldItalic from '@gladoffice/docs/src/renderer/fonts/Caladea-BoldItalic.ttf?url'
import notoSC from '@gladoffice/pdf/assets/fonts/NotoSansSC-Regular.ttf?url'
import type { FaceChooser, FaceSource } from '@gladoffice/pdf-text'

type Family = readonly [regular: string, bold: string, italic: string, boldItalic: string]

const CARLITO: Family = [carlito, carlitoBold, carlitoItalic, carlitoBoldItalic]
const SANS: Family = [sans, sansBold, sansItalic, sansBoldItalic]
const SERIF: Family = [serif, serifBold, serifItalic, serifBoldItalic]
const MONO: Family = [mono, monoBold, monoItalic, monoBoldItalic]
const CALADEA: Family = [caladea, caladeaBold, caladeaItalic, caladeaBoldItalic]
const CJK: Family = [notoSC, notoSC, notoSC, notoSC]

/** A sheet font name → the face family that draws it (first match wins). */
const FAMILIES: readonly [RegExp, Family][] = [
  [/^(calibri|carlito|aptos)/i, CARLITO],
  [/^cambria|^caladea/i, CALADEA],
  [/courier|consolas|mono|menlo|lucida console/i, MONO],
  [/arial|helvetica|liberation sans|arimo|verdana|tahoma|segoe|sans-serif/i, SANS],
  [/times|liberation serif|tinos|georgia|garamond|palatino|book antiqua|mincho|song|serif/i, SERIF],
]

const pick = (family: Family, bold: boolean, italic: boolean): FaceSource => {
  const url = family[(bold ? 1 : 0) + (italic ? 2 : 0)]!
  return { url, bold: bold && family !== CJK, italic: italic && family !== CJK }
}

/** The faces to try for a computed style: its families in order, Carlito, then CJK. */
export const chooseFaces: FaceChooser = (style) => {
  const bold = Number(style.fontWeight) >= 600
  const italic = style.fontStyle === 'italic' || style.fontStyle.startsWith('oblique')
  const families: Family[] = []
  for (const name of style.fontFamily.split(',')) {
    const clean = name.trim().replace(/^["']|["']$/g, '')
    const family = FAMILIES.find(([pattern]) => pattern.test(clean))?.[1]
    if (family && !families.includes(family)) families.push(family)
  }
  for (const fallback of [CARLITO, SANS, CJK])
    if (!families.includes(fallback)) families.push(fallback)
  return families.map((family) => pick(family, bold, italic))
}
