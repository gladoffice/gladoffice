// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Text and unit primitives shared by every parse-* module: entity decoding,
// plain-text extraction, on/off and measurement attribute readers.
import { attrsOf, findChild, findChildren, escapeXmlText, xmlParser, type XNode } from './xml-utils'
import { resolveThemeColor } from './theme'
import type { ThemeColors } from './types'

export interface RelInfo {
  target: string
  type: string
  targetMode?: string
}

/** hex color value tolerance: Word/LO accept a leading '#' (tdf#57589). Anything but
 *  six hex digits is absent: the model feeds inline CSS and SVG markup. */
export function stripHash(v: string | undefined): string | undefined {
  const hex = v?.startsWith('#') ? v.slice(1) : v
  return hex && /^[0-9A-Fa-f]{6}$/.test(hex) ? hex : undefined
}

/** Word reads a fractional w:line (Google Docs exports) and truncates it; garbage stays NaN */
export function lineTwipsOf(v: string | undefined): number {
  return v !== undefined && /^-?\d+(?:\.\d*)?$/.test(v) ? parseInt(v, 10) : NaN
}

/** w:color -> display hex; w:themeColor resolves against the live palette (beats stale w:val) */
export function colorFrom(
  container: XNode | undefined,
  theme?: ThemeColors | null,
): string | undefined {
  if (!container) return undefined
  const a = attrsOf(findChild(container, 'w:color') ?? {})
  if (a['w:themeColor'] && theme) {
    const resolved = resolveThemeColor(
      a['w:themeColor'],
      theme,
      a['w:themeTint'],
      a['w:themeShade'],
    )
    if (resolved) return resolved
  }
  const val = a['w:val']
  return val && val !== 'auto' ? stripHash(val) : undefined
}

/** explicit `<w:color w:val="auto"/>` (Word's automatic colour): it overrides an inherited
 *  style colour, so it is modeled as the literal 'auto' and resolved to the default ink on screen */
export function autoColorOf(container: XNode | undefined): 'auto' | undefined {
  if (!container) return undefined
  return attrsOf(findChild(container, 'w:color') ?? {})['w:val'] === 'auto' ? 'auto' : undefined
}

/** OOXML on/off toggle, three-state: absent → undefined, explicit off → false */
export function onOffOf(parent: XNode, name: string): boolean | undefined {
  const child = findChild(parent, name)
  if (!child) return undefined
  const val = attrsOf(child)['w:val']
  if (val === undefined) return true
  return !['0', 'false', 'none', 'off'].includes(val.toLowerCase())
}

/**
 * onOffOf for a caller that only has the raw XML of a run's rPr rather than a
 * parsed tree. Reads the toggle off the element's start tag, so both the
 * self-closing and the paired spelling are seen, and an explicit off value is
 * honoured whichever quote style wrote it. Callers that used to sniff this
 * with their own regex silently read a paired element as "not set" and a
 * single-quoted w:val="0" as set.
 */
export function onOffTagIn(xml: string, name: string): boolean | undefined {
  // case-insensitive, as the per-site regexes it replaces were
  const tag = new RegExp(`<${name}(?=[\\s/>])[^>]*>`, 'i').exec(xml)?.[0]
  if (tag === undefined) return undefined
  const val = /\bw:val=(?:"([^"]*)"|'([^']*)')/i.exec(tag)
  const raw = val?.[1] ?? val?.[2]
  if (raw === undefined) return true
  return !['0', 'false', 'none', 'off'].includes(raw.toLowerCase())
}

/** Legacy dropdown selection: result overrides default; both are zero-based entry indices. */
export function dropdownResultOf(list: XNode): string | undefined {
  const index = attrsOf(findChild(list, 'w:result') ?? findChild(list, 'w:default') ?? {})['w:val']
  const entry = findChildren(list, 'w:listEntry')[Number(index ?? 0)]
  const text = entry ? attrsOf(entry)['w:val'] : undefined
  return text === undefined ? undefined : decodeNumericCharRefs(text)
}

export function plainText(xml: string): string {
  const texts: string[] = []
  // a space at cell boundaries keeps table text from gluing together
  const re =
    /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<\/w:tc>|<w:ddList(?:\s[^>]*)?>([\s\S]*?)<\/w:ddList>|<w:fldChar\b[^>]*\bw:fldCharType=(?:"end"|'end')[^>]*>/g
  let m: RegExpExecArray | null
  let pendingGap = false
  let dropdownResult = false
  while ((m = re.exec(xml)) !== null) {
    if (m[0].startsWith('<w:fldChar')) {
      dropdownResult = false
      continue
    }
    if (m[0] === '</w:tc>') {
      pendingGap = texts.length > 0
      continue
    }
    let text = m[1]
    if (m[2] !== undefined) {
      const selected = dropdownResultOf((xmlParser.parse(m[0]) as XNode[])[0])
      dropdownResult = selected !== undefined
      if (selected === undefined) continue
      text = escapeXmlText(selected)
    } else if (dropdownResult) continue // The definition supplies the result, even with cached w:t.
    if (pendingGap) {
      texts.push(' ')
      pendingGap = false
    }
    texts.push(text)
  }
  return decodeEntities(texts.join(''))
}

/** Visible OMML leaf tokens; editing these preserves the surrounding formula tree. */
export function mathTokens(xml: string): string[] {
  const tokens: string[] = []
  const re = /<m:t(?:\s[^>]*)?>([\s\S]*?)<\/m:t>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(xml)) !== null) tokens.push(decodeEntities(m[1]))
  return tokens
}

/**
 * Numeric character references only (`&#65;` / `&#xF0B7;`), which fast-xml-parser
 * leaves alone. Text and attribute values read off the parse tree have already had
 * the five named entities resolved, so they must NOT be run through the named-entity
 * replacements again: a document whose visible text is literally `&lt;` is stored as
 * `&amp;lt;`, and a second decode would turn it into `<`.
 */
export function decodeNumericCharRefs(text: string): string {
  return text.replace(
    /&#(?:x([0-9a-f]+)|([0-9]+));/gi,
    (entity, hex: string | undefined, decimal: string | undefined) => {
      const codePoint = parseInt(hex ?? decimal ?? '', hex ? 16 : 10)
      return Number.isFinite(codePoint) &&
        codePoint >= 0 &&
        codePoint <= 0x10ffff &&
        !(codePoint >= 0xd800 && codePoint <= 0xdfff)
        ? String.fromCodePoint(codePoint)
        : entity
    },
  )
}

/** Full decode, for raw XML slices that never passed through the parser. */
export function decodeEntities(text: string): string {
  return decodeNumericCharRefs(text)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

export const EMU_PER_PX = 9525

export const EMU_PER_PT = 12700
