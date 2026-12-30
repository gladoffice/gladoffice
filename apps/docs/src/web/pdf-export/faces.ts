// SPDX-License-Identifier: Apache-2.0
/**
 * The faces Docs' Export PDF embeds (docs/spec/docs-pdf-export.md, Faces). The
 * document's own families draw in their own subsets when the export has their bytes
 * (GladOffice fonts, granted device fonts: export-fonts.ts). Every other family maps to a
 * metric-compatible face: the app's own TTF files, fetched from our origin only when a
 * page needs them (the files Docs' @font-face rules, Sheets and the PDF editor already
 * serve, so the build ships one copy); the Docs aliases (`Carlito GO`, `Aptos GO`,
 * `Segoe UI GO`, …) map with it. CJK text falls back to the GladOffice Noto Sans SC.
 */
import carlito from '@gladoffice/ui/fonts/Carlito-Regular.ttf?url'
import carlitoBold from '@gladoffice/ui/fonts/Carlito-Bold.ttf?url'
import carlitoItalic from '@gladoffice/ui/fonts/Carlito-Italic.ttf?url'
import carlitoBoldItalic from '@gladoffice/ui/fonts/Carlito-BoldItalic.ttf?url'
import sans from '@gladoffice/ui/fonts/LiberationSans-Regular.ttf?url'
import sansBold from '@gladoffice/ui/fonts/LiberationSans-Bold.ttf?url'
import sansItalic from '@gladoffice/ui/fonts/LiberationSans-Italic.ttf?url'
import sansBoldItalic from '@gladoffice/ui/fonts/LiberationSans-BoldItalic.ttf?url'
import serif from '@gladoffice/ui/fonts/LiberationSerif-Regular.ttf?url'
import serifBold from '@gladoffice/ui/fonts/LiberationSerif-Bold.ttf?url'
import serifItalic from '@gladoffice/ui/fonts/LiberationSerif-Italic.ttf?url'
import serifBoldItalic from '@gladoffice/ui/fonts/LiberationSerif-BoldItalic.ttf?url'
import mono from '@gladoffice/ui/fonts/LiberationMono-Regular.ttf?url'
import monoBold from '@gladoffice/ui/fonts/LiberationMono-Bold.ttf?url'
import monoItalic from '@gladoffice/ui/fonts/LiberationMono-Italic.ttf?url'
import monoBoldItalic from '@gladoffice/ui/fonts/LiberationMono-BoldItalic.ttf?url'
import caladea from '@gladoffice/ui/fonts/Caladea-Regular.ttf?url'
import caladeaBold from '@gladoffice/ui/fonts/Caladea-Bold.ttf?url'
import caladeaItalic from '@gladoffice/ui/fonts/Caladea-Italic.ttf?url'
import caladeaBoldItalic from '@gladoffice/ui/fonts/Caladea-BoldItalic.ttf?url'
import { metricCompatible } from '@gladoffice/fonts'
import type { FaceChooser, FaceSource } from '@gladoffice/pdf-text'

type Family = readonly [regular: string, bold: string, italic: string, boldItalic: string]

const CARLITO: Family = [carlito, carlitoBold, carlitoItalic, carlitoBoldItalic]
const SANS: Family = [sans, sansBold, sansItalic, sansBoldItalic]
const SERIF: Family = [serif, serifBold, serifItalic, serifBoldItalic]
const MONO: Family = [mono, monoBold, monoItalic, monoBoldItalic]
const CALADEA: Family = [caladea, caladeaBold, caladeaItalic, caladeaBoldItalic]
/** stands for the CJK fallback: the GladOffice Noto Sans SC subsets of the export */
const CJK = 'cjk'

/** A CSS family name → the face family that draws it (first match wins). */
const FAMILIES: readonly [RegExp, Family | typeof CJK][] = [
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

/** A face of the export; `substitutes` names the document family it draws in that family's place. */
export interface ExportFace extends FaceSource {
  substitutes?: string
}

/** What one export draws with besides the metric-compatible faces (export-fonts.ts). */
export interface ExportFonts {
  /** the document's own families' subsets, by `ownKey` */
  own: ReadonlyMap<string, readonly FaceSource[]>
  /** the CJK fallback: subsets of the GladOffice Noto Sans SC */
  cjk: readonly FaceSource[]
  quotes: ReadonlyMap<string, readonly FaceSource[]>
  /** the fallbacks of the other scripts (Arabic, Thai, Devanagari, Hangul) */
  scripts: readonly FaceSource[]
  /** the families the document names, lowercased */
  documentFamilies: ReadonlySet<string>
}

export const NO_EXPORT_FONTS: ExportFonts = {
  own: new Map(),
  cjk: [],
  quotes: new Map(),
  scripts: [],
  documentFamilies: new Set(),
}

/** A CSS family name without its quotes. */
export const cleanFamily = (name: string) => name.trim().replace(/^["']|["']$/g, '')

const STYLES = ['Regular', 'Bold', 'Italic', 'BoldItalic'] as const
/** each bundled face's file name stem (`Carlito-Bold`) and its TrueType file */
const TRUETYPE: readonly (readonly [stem: string, url: string])[] = (
  [
    ['Carlito', CARLITO],
    ['LiberationSans', SANS],
    ['LiberationSerif', SERIF],
    ['LiberationMono', MONO],
    ['Caladea', CALADEA],
  ] as const
).flatMap(([name, family]) => STYLES.map((style, i) => [`${name}-${style}`, family[i]!] as const))

/**
 * The TrueType file of a bundled face the page draws from its WOFF2 sibling (docs/spec/
 * fonts.md, Bundled metric-compatible faces): the file this export already loads to embed
 * the face, so a page picture reads and cuts it without decoding WOFF2. The bundler
 * names a file `<stem>-<hash>.woff2`, the dev server `<stem>.woff2`.
 */
export function trueTypeSibling(url: string): string | undefined {
  const file = url.split(/[?#]/)[0]!.split('/').pop()!
  return TRUETYPE.find(
    ([stem]) => file === `${stem}.woff2` || new RegExp(`^${stem}-[\\w-]{8}\\.woff2$`).test(file),
  )?.[1]
}

/** The style a computed style draws: bold from 600, italic or oblique. */
export function drawnStyle(style: CSSStyleDeclaration): { bold: boolean; italic: boolean } {
  return {
    bold: Number(style.fontWeight) >= 600 || style.fontWeight === 'bold',
    italic: style.fontStyle === 'italic' || style.fontStyle.startsWith('oblique'),
  }
}

/** The key of a document family's own subsets at a style. */
export const ownKey = (family: string, bold: boolean, italic: boolean) =>
  `${family.toLowerCase()}|${bold ? 'b' : ''}${italic ? 'i' : ''}`

const pick = (family: Family, bold: boolean, italic: boolean): FaceSource => ({
  url: family[(bold ? 1 : 0) + (italic ? 2 : 0)]!,
  bold,
  italic,
})

/**
 * The faces to try for a computed style (docs/spec/docs-pdf-export.md, Faces): each
 * family in order, as its own subsets when the export has them, else its
 * metric-compatible face; then Carlito, Liberation Sans, the CJK fallback and the other
 * scripts' (those of the text's weight first). A face
 * standing in for a document family that has no bytes says so (`substitutes`).
 */
export function faceChooser(fonts: ExportFonts): FaceChooser {
  return (style) => {
    const { bold, italic } = drawnStyle(style)
    const out: ExportFace[] = []
    const used = new Set<Family | typeof CJK>()
    let missing: string | undefined
    const push = (faces: readonly FaceSource[]) => {
      for (const face of faces) out.push(missing ? { ...face, substitutes: missing } : face)
    }
    const add = (family: Family | typeof CJK) => {
      if (used.has(family)) return
      used.add(family)
      push(family === CJK ? fonts.cjk : [pick(family, bold, italic)])
    }
    for (const [index, raw] of style.fontFamily.split(',').entries()) {
      const name = cleanFamily(raw)
      const key = ownKey(name, bold, italic)
      const own = fonts.own.get(key)
      if (own) {
        // the browser drew this family itself: later faces stand in for nothing
        missing = undefined
        out.push(...own)
        continue
      }
      // a metric-compatible face keeps the layout: nothing to report
      if (fonts.documentFamilies.has(name.toLowerCase()))
        missing = metricCompatible(name) ? undefined : name
      if (index === 0) push(fonts.quotes.get(key) ?? [])
      const family = FAMILIES.find(([pattern]) => pattern.test(name))?.[1]
      if (family) add(family)
    }
    for (const fallback of [CARLITO, SANS, CJK] as const) add(fallback)
    push(fonts.scripts.filter((face) => face.bold === bold))
    push(fonts.scripts.filter((face) => face.bold !== bold))
    return out
  }
}
