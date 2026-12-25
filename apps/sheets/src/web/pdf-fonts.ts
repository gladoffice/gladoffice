// SPDX-License-Identifier: Apache-2.0
/**
 * The faces Export PDF embeds (docs/spec/fonts.md, Exports). Each family the pages draw
 * takes its bytes from `sfntBytes`: a GladOffice font, or a device font once the user has
 * granted access and its license allows embedding. A family without bytes is drawn in
 * the metric-compatible face the app ships (Calibri and Aptos → Carlito, Arial →
 * Liberation Sans, Times New Roman → Liberation Serif, Cambria → Caladea, Courier New →
 * Liberation Mono), and the export names it. CJK text no face covers comes from the
 * GladOffice Noto Sans SC, TC, JP and KR families; Arabic, Thai and Hindi from the
 * GladOffice family of their script.
 */
import carlito from '@gladoffice/ui/fonts/Carlito-Regular.ttf?url'
import carlitoBold from '@gladoffice/ui/fonts/Carlito-Bold.ttf?url'
import carlitoItalic from '@gladoffice/ui/fonts/Carlito-Italic.ttf?url'
import carlitoBoldItalic from '@gladoffice/ui/fonts/Carlito-BoldItalic.ttf?url'
// the same files the Docs and PDF editors serve (one copy in the build)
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
import { metricCompatible, scriptFaces, sfntBytes, type SfntResult } from '@gladoffice/fonts'
import {
  faceLoader,
  fetchFace,
  type FaceChooser,
  type FaceLoader,
  type FaceSource,
} from '@gladoffice/pdf-text'

type Family = readonly [regular: string, bold: string, italic: string, boldItalic: string]

const CARLITO: Family = [carlito, carlitoBold, carlitoItalic, carlitoBoldItalic]
const SANS: Family = [sans, sansBold, sansItalic, sansBoldItalic]
const SERIF: Family = [serif, serifBold, serifItalic, serifBoldItalic]
const MONO: Family = [mono, monoBold, monoItalic, monoBoldItalic]
const CALADEA: Family = [caladea, caladeaBold, caladeaItalic, caladeaBoldItalic]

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
  return { url, bold, italic }
}

const isBold = (style: CSSStyleDeclaration) => Number(style.fontWeight) >= 600

/** The family names of a computed `font-family`, unquoted. */
const familyNames = (fontFamily: string): string[] =>
  fontFamily
    .split(',')
    .map((name) => name.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean)

/** The metric-compatible faces for a computed style: its families in order, then Carlito. */
export const fallbackFaces: FaceChooser = (style) => {
  const bold = isBold(style)
  const italic = style.fontStyle === 'italic' || style.fontStyle.startsWith('oblique')
  const families: Family[] = []
  for (const name of familyNames(style.fontFamily)) {
    const family = FAMILIES.find(([pattern]) => pattern.test(name))?.[1]
    if (family && !families.includes(family)) families.push(family)
  }
  for (const fallback of [CARLITO, SANS]) if (!families.includes(fallback)) families.push(fallback)
  return families.map((family) => pick(family, bold, italic))
}

/** Names that are not a font the user chose: generic families and the app's own faces. */
const NOT_CHOSEN =
  /^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|-apple-system|blinkmacsystemfont|ui-[\w-]+|carlito|caladea|liberation (?:sans|serif|mono))$/i

const CJK = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/u

/** The GladOffice CJK families, the UI language's script first. */
function cjkFamilies(lang: string): string[] {
  const first = lang.startsWith('ja')
    ? 'Noto Sans JP'
    : lang.startsWith('ko')
      ? 'Noto Sans KR'
      : /^zh-(?:tw|hk|mo|hant)/i.test(lang)
        ? 'Noto Sans TC'
        : 'Noto Sans SC'
  const all = ['Noto Sans SC', 'Noto Sans TC', 'Noto Sans JP', 'Noto Sans KR']
  return [first, ...all.filter((family) => family !== first)]
}

interface PdfFaces {
  /** the faces to try for a computed style, best first */
  choose: FaceChooser
  load: FaceLoader
  /** the families drawn in a substitute, in the order the pages use them */
  substituted: string[]
}

type BytesOf = (family: string, weight: number, text: string) => Promise<SfntResult>

/**
 * The faces for `pages`: what each family draws (its first family, at regular or bold
 * weight), with those characters' bytes fetched up front, since a face must be known
 * before the words are read. Never prompts for device fonts.
 */
export async function pdfFaces(
  pages: readonly HTMLElement[],
  lang: string,
  bytesOf: BytesOf = sfntBytes,
): Promise<PdfFaces> {
  const drawn = new Map<string, Map<number, Set<string>>>()
  const cjk = new Set<string>()
  const scripts = scriptFaces(bytesOf)
  for (const page of pages) {
    const doc = page.ownerDocument
    const walker = doc.createTreeWalker(page, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue ?? ''
      if (!text.trim() || !node.parentElement) continue
      const style = doc.defaultView!.getComputedStyle(node.parentElement)
      const family = familyNames(style.fontFamily)[0]
      if (!family) continue
      const weights = drawn.get(family) ?? new Map<number, Set<string>>()
      drawn.set(family, weights)
      const weight = isBold(style) ? 700 : 400
      const chars = weights.get(weight) ?? new Set<string>()
      weights.set(weight, chars)
      scripts.add(text, weight === 700)
      for (const char of text) {
        if (/\s/.test(char)) continue
        chars.add(char)
        if (CJK.test(char)) cjk.add(char)
      }
    }
  }
  const bytes = new Map<string, Uint8Array>()
  /** Synthetic URLs for the subsets, served from `bytes` by the loader. */
  const register = (result: SfntResult & { ok: true }, label: string, bold: boolean) =>
    result.faces.map((face, index): FaceSource => {
      const url = `gladoffice-sfnt:${label}:${index}`
      bytes.set(url, face.bytes)
      return { url, bold, italic: false }
    })
  const chosen = new Map<string, FaceSource[]>()
  const substituted: string[] = []
  for (const [family, weights] of drawn) {
    if (NOT_CHOSEN.test(family)) continue
    for (const [weight, chars] of weights) {
      const result = await bytesOf(family, weight, [...chars].join(''))
      if (result.ok)
        chosen.set(`${weight} ${family}`, register(result, `${weight} ${family}`, weight >= 600))
      else if (!metricCompatible(family) && !substituted.includes(family)) substituted.push(family)
    }
  }
  const cjkFaces: FaceSource[] = []
  let rest = [...cjk].join('')
  for (const family of cjkFamilies(lang)) {
    if (!rest) break
    const result = await bytesOf(family, 400, rest)
    if (!result.ok) continue
    cjkFaces.push(...register(result, family, false))
    const covered = new Set(result.faces.flatMap((face) => [...face.text]))
    rest = [...rest].filter((char) => !covered.has(char)).join('')
  }
  const others = (await scripts.faces())
    .flatMap(({ face, bold }, i) => register({ ok: true, faces: [face] }, `script ${i}`, bold))
    .map((source) => ({ ...source, fallback: true }))
  const load = faceLoader(async (url) => bytes.get(url) ?? fetchFace(url))
  const choose: FaceChooser = (style) => {
    const family = familyNames(style.fontFamily)[0] ?? ''
    const bold = isBold(style)
    const own = chosen.get(`${bold ? 700 : 400} ${family}`) ?? []
    // the cuts of the text's weight first
    const script = [true, false].flatMap((same) =>
      others.filter((face) => (face.bold === bold) === same),
    )
    return [...own, ...fallbackFaces(style), ...cjkFaces, ...script]
  }
  return { choose, load, substituted }
}
