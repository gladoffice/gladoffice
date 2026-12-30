// SPDX-License-Identifier: Apache-2.0
/**
 * The web fonts of the page pictures (docs/spec/docs-pdf-export.md, Pages). A page
 * picture is an SVG image, which sees no document fonts: each @font-face it needs goes
 * in as a data URL. modern-screenshot would embed every face of every family a page
 * names, whole, on every page (tens of megabytes per page). Instead one stylesheet is
 * built per export: only the document's @font-face rules for families its sheets use,
 * each face cut by hb-subset to the characters the document holds. The text the PDF
 * draws is hidden in the picture, but it still lays out there, so its faces keep their
 * metrics; the bundled metric-compatible faces, drawn on the page from WOFF2, are cut from
 * their TrueType files (`trueTypeSibling`); other WOFF2 faces (which hb-subset cannot read)
 * are left out unless they draw non-Latin characters, and the large CJK ones and the slices
 * of the GladOffice Noto Sans and Serif SC are replaced by subsets of the GladOffice Noto
 * Sans SC (Noto Serif SC for a serif face), one rule per subset with the characters it draws
 * as its unicode-range.
 * A face whose unicode-range holds none of the document's characters is never read.
 */
import { MATH_FAMILY, inRange, intersectRanges } from '@gladoffice/fonts'
import type { FaceLoader, Subsetter } from '@gladoffice/pdf-text'
import { toBase64 } from '@gladoffice/platform/base64'
import type { CjkFallback } from './export-fonts'
import { trueTypeSibling } from './faces'
import { sheetNodes } from './sheets'

/** Characters every picture may draw beyond the sheets' text: list markers, numbers. */
const ALWAYS =
  ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~' +
  ' •◦▪▫■□●○◆◇►▶➢➤✓✔–—…·'

/** A WOFF2 face at least this large is replaced by the CJK subset when it can be. */
const LARGE_FACE = 1_000_000
/**
 * A slice of the GladOffice Noto Sans or Serif SC, which the CLI's page draws CJK in in place
 * of the bundled subsets: each is small, but a CJK page touches dozens, so they take the
 * shared cut as the large faces do.
 */
const NOTO_SC_SLICE = /\/noto(sans|serif)sc\/[\w-]+\.woff2$/

const familyName = (value: string) =>
  value
    .trim()
    .replace(/^["']|["']$/g, '')
    .toLowerCase()

/** A face source of a picture rule; `range` gives it a rule of its own. */
interface PictureSource {
  src: string
  range?: string
}

/** The @font-face CSS shared by every page picture of `sheets`. */
export async function pictureFontCss(
  sheets: readonly HTMLElement[],
  load: FaceLoader,
  subset: Subsetter,
  cjk: CjkFallback,
): Promise<string> {
  const doc = sheets[0]?.ownerDocument
  const view = doc?.defaultView
  if (!doc || !view) return ''
  const families = new Set<string>()
  const chars = new Set<string>(ALWAYS)
  for (const node of sheetNodes(sheets, NodeFilter.SHOW_TEXT))
    for (const char of node.nodeValue ?? '') chars.add(char)
  for (const node of sheetNodes(sheets, NodeFilter.SHOW_ELEMENT)) {
    const element = node as Element
    for (const name of view.getComputedStyle(element).fontFamily.split(','))
      families.add(familyName(name))
    // attr() markers (list numbers, field labels) and custom-property markers
    for (const attribute of element.attributes) for (const char of attribute.value) chars.add(char)
  }
  const text = [...chars]
  const face = pictureFaces(text, load, subset, cjk)
  const out: string[] = []
  for (const rule of fontFaceRules(doc)) {
    const family = familyName(rule.style.getPropertyValue('font-family'))
    if (!families.has(family)) continue
    // equations stay in the picture: their delimiters grow only in the math font
    const math = family === MATH_FAMILY.toLowerCase()
    const range = rule.style.getPropertyValue('unicode-range')
    if (range) {
      const covers = inRange(range)
      if (!text.some((char) => covers(char.codePointAt(0)!))) continue
    }
    const base = rule.parentStyleSheet?.href ?? doc.baseURI
    const sources: PictureSource[] = []
    for (const match of rule.style.getPropertyValue('src').matchAll(/url\((['"]?)([^'")]+)\1\)/g)) {
      // a bundled metric face draws on the page from WOFF2; the picture cuts the TrueType
      // file the export embeds (one load for both), so its hidden text keeps the metrics
      const href = new URL(match[2]!, base).href
      const url = trueTypeSibling(href) ?? href
      // a strut face (docs/spec/docs-layout-fields.md, East Asian line boxes) draws no
      // character but sizes the CJK line boxes: without it the picture's lines were
      // taller than the page's and its text slid down the page; it goes in whole
      if (isStrutFace(rule)) {
        const face = await load({ url, bold: false, italic: false })
        if (face) sources.push({ src: wholeFace(face.bytes) })
        continue
      }
      sources.push(...(await face(url, math)))
    }
    const rest = (src: string, range?: string) =>
      Array.from(rule.style, (name) =>
        name === 'src'
          ? `src:${src}`
          : name === 'unicode-range' && range
            ? ''
            : `${name}:${rule.style.getPropertyValue(name)}`,
      )
        .concat(range ? [`unicode-range:${range}`] : [])
        .filter(Boolean)
        .join(';')
    const plain = sources.filter((source) => !source.range)
    if (plain.length) out.push(`@font-face{${rest(plain.map((source) => source.src).join(','))}}`)
    for (const source of sources) {
      if (!source.range) continue
      // only the rule's own characters: a CJK rule that also claimed the space would give
      // every line of its family the CJK face's height, and the text below would slide down
      const own = range ? intersectRanges(range, source.range) : source.range
      if (own) out.push(`@font-face{${rest(source.src, own)}}`)
    }
  }
  return out.join('\n')
}

/**
 * `pictureFace` for the export's characters, once per face: the many rules that name one
 * file (Carlito draws a dozen Office aliases) share its decoding and its cut.
 */
export function pictureFaces(
  text: string[],
  load: FaceLoader,
  subset: Subsetter,
  cjk: CjkFallback,
): (url: string, math?: boolean) => Promise<PictureSource[]> {
  const cut = new Map<string, Promise<PictureSource[]>>()
  return (url, math = false) => {
    const key = `${math}\n${url}`
    let sources = cut.get(key)
    if (!sources) {
      sources = pictureFace(url, text, load, subset, cjk, math)
      cut.set(key, sources)
    }
    return sources
  }
}

/**
 * One face as CSS sources (`url(data:…) format(…)`): none when no character of the
 * document needs it, the CJK fallback's subsets (each with its range) for a large face.
 * The math font (`math`) goes in whole even for Latin text: its delimiters' glyph variants
 * have no characters of their own.
 */
export async function pictureFace(
  url: string,
  text: string[],
  load: FaceLoader,
  subset: Subsetter,
  cjk: CjkFallback,
  math = false,
): Promise<PictureSource[]> {
  const face = await load({ url, bold: false, italic: false })
  if (!face) return []
  const covered = text.filter((char) => face.has(char.codePointAt(0)!))
  if (covered.length === 0) return []
  if (isSfnt(face.bytes))
    return [{ src: truetype(await subset.subset(face.bytes, covered.join(''))) }]
  if (!math && !covered.some((char) => char.codePointAt(0)! >= 0x250)) return []
  if (face.bytes.length >= LARGE_FACE || NOTO_SC_SLICE.test(url)) {
    // text that stays in the picture (vertical text) keeps its design: a serif face is cut
    // from Noto Serif SC, and from Noto Sans SC only when that cannot be read
    for (const serif of /serif/i.test(url) ? [true, false] : [false]) {
      const faces = await cjk(covered.join(''), serif)
      const drawn = new Set(faces?.flatMap((f) => [...f.text]))
      if (faces && covered.every((char) => drawn.has(char)))
        return faces.map((f) => ({ src: truetype(f.bytes), range: unicodeRange(f.text) }))
    }
  }
  return [{ src: wholeFace(face.bytes) }]
}

/** A face file as a CSS source, uncut. */
function wholeFace(bytes: Uint8Array): string {
  return isSfnt(bytes)
    ? truetype(bytes)
    : `url(data:font/woff2;base64,${toBase64(bytes)}) format("woff2")`
}

/** The characters of `text` as a unicode-range value. */
function unicodeRange(text: string): string {
  return [...new Set(text)].map((char) => `U+${char.codePointAt(0)!.toString(16)}`).join(',')
}

function truetype(bytes: Uint8Array): string {
  return `url(data:font/ttf;base64,${toBase64(bytes)}) format("truetype")`
}

/** TrueType or OpenType (not WOFF or WOFF2). */
function isSfnt(bytes: Uint8Array): boolean {
  const tag = String.fromCharCode(...bytes.subarray(0, 4))
  return tag === '\0\x01\0\0' || tag === 'OTTO' || tag === 'true'
}

/** A face that only sets line metrics: the Docs line-box struts (`GladOffice Grid Strut`, `GladOffice Strut …`). */
export function isStrutFace(rule: Pick<CSSFontFaceRule, 'style'>): boolean {
  const family = familyName(rule.style.getPropertyValue('font-family'))
  return (
    /^gladoffice (grid )?strut\b/.test(family) && !!rule.style.getPropertyValue('ascent-override')
  )
}

function fontFaceRules(doc: Document): CSSFontFaceRule[] {
  const out: CSSFontFaceRule[] = []
  const visit = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (rule instanceof CSSFontFaceRule) out.push(rule)
      else if (rule instanceof CSSGroupingRule) visit(rule.cssRules)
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
