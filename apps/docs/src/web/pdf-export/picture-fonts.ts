// SPDX-License-Identifier: Apache-2.0
/**
 * The web fonts of the page pictures (docs/spec/docs-pdf-export.md, Pages). A page
 * picture is an SVG image, which sees no document fonts: each @font-face it needs goes
 * in as a data URL. modern-screenshot would embed every face of every family a page
 * names, whole, on every page (tens of megabytes per page). Instead one stylesheet is
 * built per export: only the document's @font-face rules for families its sheets use,
 * each face cut by hb-subset to the characters the document holds. The text the PDF
 * draws is hidden in the picture, but it still lays out there, so its faces keep their
 * metrics; WOFF2 faces (which hb-subset cannot read) are left out unless they draw
 * non-Latin characters, and the large CJK ones are replaced by the Noto Sans SC subset.
 */
import type { FaceLoader, Subsetter } from '@gladoffice/pdf-text'

/** Characters every picture may draw beyond the sheets' text: list markers, numbers. */
const ALWAYS =
  ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~' +
  ' •◦▪▫■□●○◆◇►▶➢➤✓✔–—…·'

/** A WOFF2 face at least this large is replaced by the CJK subset when it can be. */
const LARGE_FACE = 1_000_000

const familyName = (value: string) =>
  value
    .trim()
    .replace(/^["']|["']$/g, '')
    .toLowerCase()

/** The @font-face CSS shared by every page picture of `sheets`. */
export async function pictureFontCss(
  sheets: readonly HTMLElement[],
  load: FaceLoader,
  subset: Subsetter,
  cjkUrl: string,
): Promise<string> {
  const doc = sheets[0]?.ownerDocument
  const view = doc?.defaultView
  if (!doc || !view) return ''
  const families = new Set<string>()
  const chars = new Set<string>(ALWAYS)
  for (const sheet of sheets) {
    for (const char of sheet.textContent ?? '') chars.add(char)
    for (const element of [sheet, ...sheet.querySelectorAll('*')]) {
      for (const name of view.getComputedStyle(element).fontFamily.split(','))
        families.add(familyName(name))
      // attr() markers (list numbers, field labels) and custom-property markers
      for (const attribute of element.attributes)
        for (const char of attribute.value) chars.add(char)
    }
  }
  const text = [...chars]
  const out: string[] = []
  for (const rule of fontFaceRules(doc)) {
    if (!families.has(familyName(rule.style.getPropertyValue('font-family')))) continue
    const base = rule.parentStyleSheet?.href ?? doc.baseURI
    const sources: string[] = []
    for (const match of rule.style.getPropertyValue('src').matchAll(/url\((['"]?)([^'")]+)\1\)/g)) {
      const source = await pictureFace(new URL(match[2]!, base).href, text, load, subset, cjkUrl)
      if (source) sources.push(source)
    }
    if (sources.length === 0) continue
    const descriptors = Array.from(rule.style, (name) =>
      name === 'src' ? `src:${sources.join(',')}` : `${name}:${rule.style.getPropertyValue(name)}`,
    )
    out.push(`@font-face{${descriptors.join(';')}}`)
  }
  return out.join('\n')
}

/** One face as a CSS source (`url(data:…) format(…)`), or null when no character of the document needs it. */
async function pictureFace(
  url: string,
  text: string[],
  load: FaceLoader,
  subset: Subsetter,
  cjkUrl: string,
): Promise<string | null> {
  const face = await load({ url, bold: false, italic: false })
  if (!face) return null
  const covered = text.filter((char) => face.has(char.codePointAt(0)!))
  if (covered.length === 0) return null
  if (isSfnt(face.bytes)) return truetype(await subset.subset(face.bytes, covered.join('')))
  if (!covered.some((char) => char.codePointAt(0)! >= 0x250)) return null
  if (face.bytes.length >= LARGE_FACE) {
    const cjk = await load({ url: cjkUrl, bold: false, italic: false })
    if (cjk && covered.every((char) => cjk.has(char.codePointAt(0)!)))
      return truetype(await subset.subset(cjk.bytes, covered.join('')))
  }
  return `url(data:font/woff2;base64,${base64(face.bytes)}) format("woff2")`
}

function truetype(bytes: Uint8Array): string {
  return `url(data:font/ttf;base64,${base64(bytes)}) format("truetype")`
}

/** TrueType or OpenType (not WOFF or WOFF2). */
function isSfnt(bytes: Uint8Array): boolean {
  const tag = String.fromCharCode(...bytes.subarray(0, 4))
  return tag === '\0\x01\0\0' || tag === 'OTTO' || tag === 'true'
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

function base64(bytes: Uint8Array): string {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  return btoa(binary)
}
