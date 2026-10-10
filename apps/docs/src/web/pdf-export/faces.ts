// SPDX-License-Identifier: Apache-2.0
/**
 * The faces Docs' Export PDF embeds (docs/spec/docs-pdf-export.md, Faces): the app's
 * own TTF files, fetched from our origin only when a page needs them. The URLs are the
 * files Docs' @font-face rules, Sheets and the PDF editor already serve, so the build
 * ships one copy. A document family the app does not ship maps to its metric-compatible
 * face; the Docs aliases (`Carlito GO`, `Aptos GO`, `Segoe UI GO`, …) map with it.
 */
import carlito from '@gladoffice/ui/fonts/Carlito-Regular.ttf?url'
import carlitoBold from '@gladoffice/ui/fonts/Carlito-Bold.ttf?url'
import carlitoItalic from '@gladoffice/ui/fonts/Carlito-Italic.ttf?url'
import carlitoBoldItalic from '@gladoffice/ui/fonts/Carlito-BoldItalic.ttf?url'
import sans from '../../renderer/fonts/LiberationSans-Regular.ttf?url'
import sansBold from '../../renderer/fonts/LiberationSans-Bold.ttf?url'
import sansItalic from '../../renderer/fonts/LiberationSans-Italic.ttf?url'
import sansBoldItalic from '../../renderer/fonts/LiberationSans-BoldItalic.ttf?url'
import serif from '../../renderer/fonts/LiberationSerif-Regular.ttf?url'
import serifBold from '../../renderer/fonts/LiberationSerif-Bold.ttf?url'
import serifItalic from '../../renderer/fonts/LiberationSerif-Italic.ttf?url'
import serifBoldItalic from '../../renderer/fonts/LiberationSerif-BoldItalic.ttf?url'
import mono from '../../renderer/fonts/LiberationMono-Regular.ttf?url'
import monoBold from '../../renderer/fonts/LiberationMono-Bold.ttf?url'
import monoItalic from '../../renderer/fonts/LiberationMono-Italic.ttf?url'
import monoBoldItalic from '../../renderer/fonts/LiberationMono-BoldItalic.ttf?url'
import caladea from '../../renderer/fonts/Caladea-Regular.ttf?url'
import caladeaBold from '../../renderer/fonts/Caladea-Bold.ttf?url'
import caladeaItalic from '../../renderer/fonts/Caladea-Italic.ttf?url'
import caladeaBoldItalic from '../../renderer/fonts/Caladea-BoldItalic.ttf?url'
// Docs' own CJK faces are WOFF2 subsets, which hb-subset cannot read
import notoSC from '@gladoffice/pdf/assets/fonts/NotoSansSC-Regular.ttf?url'
import type { FaceChooser, FaceSource } from '@gladoffice/pdf-text'

type Family = readonly [regular: string, bold: string, italic: string, boldItalic: string]

const CARLITO: Family = [carlito, carlitoBold, carlitoItalic, carlitoBoldItalic]
const SANS: Family = [sans, sansBold, sansItalic, sansBoldItalic]
const SERIF: Family = [serif, serifBold, serifItalic, serifBoldItalic]
const MONO: Family = [mono, monoBold, monoItalic, monoBoldItalic]
const CALADEA: Family = [caladea, caladeaBold, caladeaItalic, caladeaBoldItalic]
const CJK: Family = [notoSC, notoSC, notoSC, notoSC]

/** The CJK face (Noto Sans SC), also standing in for Docs' WOFF2 CJK faces in page pictures. */
export const CJK_FACE_URL = notoSC

/** A CSS family name → the face family that draws it (first match wins). */
const FAMILIES: readonly [RegExp, Family][] = [
  [/^(calibri|carlito|aptos)/i, CARLITO],
  [/^(cambria|caladea)/i, CALADEA],
  [
    /cjk|dengxian|yahei|simsun|simhei|nsimsun|fangsong|kaiti|songti|heiti|pingfang|hiragino|mincho|gothic\s*(pro|std)|meiryo|ms\s*(p?gothic|p?mincho)|yu\s*(gothic|mincho)|mingliu|pmingliu|jhenghei|biaukai|^等线|^宋体|^黑体|^微软雅黑|^仿宋|^楷体/i,
    CJK,
  ],
  [/courier|consolas|mono|menlo|lucida console/i, MONO],
  [
    /arial|helvetica|liberation sans|arimo|verdana|tahoma|segoe|century gothic|lucida|trebuchet|sans-serif|^system-ui$/i,
    SANS,
  ],
  [/times|liberation serif|tinos|georgia|garamond|palatino|book antiqua|serif/i, SERIF],
]

const pick = (family: Family, bold: boolean, italic: boolean): FaceSource => ({
  url: family[(bold ? 1 : 0) + (italic ? 2 : 0)]!,
  bold: bold && family !== CJK,
  italic: italic && family !== CJK,
})

/** The faces to try for a computed style: its families in order, then Carlito, Liberation Sans and Noto Sans SC. */
export const chooseFaces: FaceChooser = (style) => {
  const bold = Number(style.fontWeight) >= 600 || style.fontWeight === 'bold'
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
