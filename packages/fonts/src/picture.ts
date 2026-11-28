// SPDX-License-Identifier: Apache-2.0
/**
 * The web fonts of a page picture (docs/spec/fonts.md, Exports). A picture is a
 * foreignObject SVG drawn from a data URL, which sees no document fonts: each face it
 * draws goes in as a data URL. modern-screenshot would inline every @font-face rule of
 * every family the page names, so every unicode-range slice of a sliced family (tens of
 * megabytes, which WebKit refuses to load). Here only the rules of the families the page
 * uses that draw one of its characters go in: per face, a character draws in the last
 * declared rule whose unicode-range covers it (as the browser picks).
 *
 * Docs' HTML export takes the same rules with How much of each font
 * (docs/spec/font-embedding.md, 7): `slices` as above, `font` every rule of each face
 * drawn, `characters` each needed rule's file cut to the characters it draws.
 */
import type { FontEmbedScope } from '@gladoffice/platform/font-embed'
import { inRange } from './loader'
import { toBase64 } from '@gladoffice/platform/base64'

/** Characters a picture may draw beyond its text: numbers and punctuation. */
const ALWAYS = ' !"#$%&\'()*+,-./0123456789:;<=>?@[\\]^_`{|}~'

const FONT_FACE_RULE = 5

/** The descriptors that make rules one face, whose unicode-ranges split its characters. */
const FACE = ['font-family', 'font-weight', 'font-style', 'font-stretch']

const familyName = (value: string) =>
  value
    .trim()
    .replace(/^["']|["']$/g, '')
    .toLowerCase()

/** modern-screenshot's `font` option: the faces to inline, or none at all. */
export type PictureFont = { cssText: string } | false

/**
 * A function giving the `font` option of modern-screenshot for a picture of a node: the
 * @font-face rules its text needs, their files inlined. Each file is fetched once per
 * function, so one is made per export and used for all its pages.
 */
export function pictureFonts({ scope = 'slices' }: { scope?: FontEmbedScope } = {}): (
  node: Element,
) => Promise<PictureFont> {
  const files = new Map<string, Promise<string | null>>()
  const dataUrl = (url: string) => {
    let file = files.get(url)
    if (!file) files.set(url, (file = fetchDataUrl(url)))
    return file
  }
  const ranges = new WeakMap<CSSFontFaceRule, (codePoint: number) => boolean>()
  const covers = (rule: CSSFontFaceRule) => {
    let has = ranges.get(rule)
    if (!has) {
      const range = rule.style.getPropertyValue('unicode-range')
      ranges.set(rule, (has = range ? inRange(range) : () => true))
    }
    return has
  }
  return async (node) => {
    const doc = node.ownerDocument
    const view = doc.defaultView
    if (!view) return false
    // each family named, with the weights asked of it
    const families = new Map<string, Set<number>>()
    let text = ALWAYS
    for (const element of [node, ...node.querySelectorAll('*')]) {
      const style = view.getComputedStyle(element)
      const weight = cssWeight(style.fontWeight)
      for (const name of style.fontFamily.split(',')) {
        const family = familyName(name)
        families.set(family, (families.get(family) ?? new Set()).add(weight))
      }
      // attr() markers and field labels; an ASCII value draws in the slice ALWAYS picks
      // (and long data URLs of pictures need no reading)
      for (const { value } of element.attributes)
        if (/[\u0080-\u{10ffff}]/u.test(value)) text += value
    }
    const content = node.textContent ?? ''
    // text-transform may draw either case
    text += content + content.toUpperCase() + content.toLowerCase()
    const chars = new Set(Array.from(text, (char) => char.codePointAt(0)!))
    // the rules of each face (family, weight, style, stretch) of the families named
    const faces = new Map<string, CSSFontFaceRule[]>()
    for (const rule of fontFaceRules(doc)) {
      if (!families.has(familyName(rule.style.getPropertyValue('font-family')))) continue
      const key = FACE.map((name) => rule.style.getPropertyValue(name).trim()).join('|')
      faces.set(key, [...(faces.get(key) ?? []), rule])
    }
    // each needed rule with the characters it draws
    const needed = new Map<CSSFontFaceRule, string>()
    for (const rules of faces.values()) {
      if (!drawsWeight(rules[0]!, faces, families)) continue
      if (scope === 'font') for (const rule of rules) needed.set(rule, '')
      for (const char of chars)
        for (let i = rules.length - 1; i >= 0; i--)
          if (covers(rules[i]!)(char)) {
            needed.set(rules[i]!, (needed.get(rules[i]!) ?? '') + String.fromCodePoint(char))
            break
          }
    }
    const out: string[] = []
    for (const rule of [...faces.values()].flat()) {
      if (!needed.has(rule)) continue
      const base = rule.parentStyleSheet?.href ?? doc.baseURI
      let css = rule.cssText
      for (const match of css.matchAll(/url\((['"]?)([^'")]+)\1\)/g)) {
        if (match[2]!.startsWith('data:')) continue
        const url = resolve(match[2]!, base)
        const cut = url && scope === 'characters' && (await cutDataUrl(url, needed.get(rule)!))
        if (cut) {
          css = css
            .replace(match[0], `url("${cut}")`)
            .replace(/format\((['"]?)(woff2?|opentype)\1\)/, 'format("truetype")')
          continue
        }
        const inlined = url && (await dataUrl(url))
        if (inlined) css = css.replace(match[0], `url("${inlined}")`)
      }
      out.push(css)
    }
    return out.length ? { cssText: out.join('\n') } : false
  }
}

/** A CSS font-weight as a number (`normal` 400, `bold` 700). */
function cssWeight(value: string): number {
  const weight = value.trim()
  return weight === 'bold' ? 700 : parseFloat(weight) || 400
}

/** The weights a face's rule declares, as a range. */
function faceWeights(rule: CSSFontFaceRule): [number, number] {
  const [lo = 'normal', hi = lo] = rule.style.getPropertyValue('font-weight').trim().split(/\s+/)
  return [cssWeight(lo), cssWeight(hi)]
}

/**
 * Whether the browser may draw a weight the page asks of the family in this face: one
 * that holds the weight, or, when no face of the family does, the nearest lighter or
 * heavier face (CSS font matching picks one of the two).
 */
function drawsWeight(
  rule: CSSFontFaceRule,
  faces: Map<string, CSSFontFaceRule[]>,
  families: Map<string, Set<number>>,
): boolean {
  const family = familyName(rule.style.getPropertyValue('font-family'))
  const others = [...faces.values()]
    .map((rules) => rules[0]!)
    .filter((other) => familyName(other.style.getPropertyValue('font-family')) === family)
    .map(faceWeights)
  const [lo, hi] = faceWeights(rule)
  for (const weight of families.get(family) ?? []) {
    if (lo <= weight && weight <= hi) return true
    if (others.some(([a, b]) => a <= weight && weight <= b)) continue
    const lighter = Math.max(...others.map(([, b]) => b).filter((b) => b < weight))
    const heavier = Math.min(...others.map(([a]) => a).filter((a) => a > weight))
    if (hi === lighter || lo === heavier) return true
  }
  return false
}

/** A font file as a data URL with its own type; null when it cannot be read. */
async function fetchDataUrl(url: string): Promise<string | null> {
  try {
    const response = await fetch(url)
    if (!response.ok) return null
    const bytes = new Uint8Array(await response.arrayBuffer())
    const type = response.headers.get('content-type')?.split(';')[0]?.trim()
    return `data:${type && type !== 'application/octet-stream' ? type : fontType(url)};base64,${toBase64(bytes)}`
  } catch {
    return null
  }
}

/**
 * A font file cut to `text` (plus the space) with the HarfBuzz subsetter, as a TrueType
 * data URL; null when it cannot be read or cut (the whole file goes in then). The decoder
 * and the subsetter load only for this.
 */
async function cutDataUrl(url: string, text: string): Promise<string | null> {
  try {
    const response = await fetch(url)
    if (!response.ok) return null
    let bytes: Uint8Array = new Uint8Array(await response.arrayBuffer())
    if (String.fromCharCode(...bytes.subarray(0, 4)) === 'wOF2')
      bytes = await (await import('./woff2')).woff2ToSfnt(bytes)
    const { subset } = await import('./sfnt-bytes')
    return `data:font/ttf;base64,${toBase64(await subset.subset(bytes, `${text} `))}`
  } catch {
    return null
  }
}

/** An absolute URL; null for one that cannot be resolved (a frame's about:srcdoc base). */
function resolve(url: string, base: string): string | null {
  try {
    return new URL(url, base).href
  } catch {
    return null
  }
}

/** A font file's type by its extension. */
function fontType(url: string): string {
  const ext = /\.([a-z0-9]+)(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase()
  return ext === 'woff' || ext === 'ttf' || ext === 'otf' ? `font/${ext}` : 'font/woff2'
}

function fontFaceRules(doc: Document): CSSFontFaceRule[] {
  const out: CSSFontFaceRule[] = []
  const visit = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (rule.type === FONT_FACE_RULE) out.push(rule as CSSFontFaceRule)
      else if ('cssRules' in rule) visit((rule as CSSGroupingRule).cssRules)
    }
  }
  for (const sheet of doc.styleSheets) {
    try {
      visit(sheet.cssRules)
    } catch {
      /* another origin's stylesheet: not ours to read */
    }
  }
  return out
}
