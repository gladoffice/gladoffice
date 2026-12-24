// SPDX-License-Identifier: Apache-2.0
// Fields whose visible result Word computes itself (docs/spec/docs-word-fidelity.md, 2):
// SET shows nothing, SYMBOL shows one character. Display only: the source XML is untouched.
import { decodeEntities } from '../parse-xml-text'
import { decodeSymbolChar, isSymbolFont } from '../symbol-fonts'
import { escapeXmlAttr, escapeXmlText } from '../xml-utils'
import { firstElement } from './values'

const COMPUTED_RE =
  /<w:instrText[^>]*>\s*\\?(?:SET|SYMBOL)\b|<w:fldSimple\b[^>]*\bw:instr="\s*\\?(?:SET|SYMBOL)\b/i
const FLD_CHAR_RE = /<w:fldChar\b[^>]*\bw:fldCharType=(?:"(begin|end)"|'(begin|end)')[^>]*>/g
const FLD_SIMPLE_RE =
  /<w:fldSimple\b[^>]*\bw:instr="([^"]*)"[^>]*?(?:\/>|>[\s\S]*?<\/w:fldSimple>)/g

/** the run that SYMBOL code [\f font] [\s size] [\h] displays, '' for SET, null for other fields */
function computedResult(instr: string, rPr: string): string | null {
  const m = /^\s*\\?(SET|SYMBOL)\b\s*(.*)$/is.exec(instr)
  if (!m) return null
  if (m[1].toUpperCase() === 'SET') return ''
  const args = m[2]
  const raw = /^"?\s*(0x[0-9a-f]+|\d+)/i.exec(args)?.[1]
  if (!raw) return null
  const code = raw.toLowerCase().startsWith('0x') ? parseInt(raw, 16) : parseInt(raw, 10)
  if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return null
  const font = /\\f\s*(?:"([^"]*)"|(\S+))/i.exec(args)?.slice(1, 3).find(Boolean)
  const size = parseFloat(/\\s\s*(\d+(?:\.\d+)?)/i.exec(args)?.[1] ?? '')
  // a symbol face maps to its Unicode stand-in (as w:sym does); a text face keeps the code point
  const mapped = font && isSymbolFont(font) ? decodeSymbolChar(font, code) : null
  const char = mapped ?? String.fromCodePoint(code)
  let props = rPr.replace(/^<w:rPr>|<\/w:rPr>$/g, '')
  if (font && !mapped) {
    const f = escapeXmlAttr(font)
    props =
      `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}"/>` +
      props.replace(/<w:rFonts\b[^>]*\/>/, '')
  }
  if (size > 0) {
    const sz = String(Math.round(size * 2))
    props =
      props.replace(/<w:szCs?\b[^>]*\/>/g, '') + `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>`
  }
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${escapeXmlText(char)}</w:t></w:r>`
}

function runStartBefore(xml: string, index: number): number {
  return Math.max(xml.lastIndexOf('<w:r>', index), xml.lastIndexOf('<w:r ', index))
}

/**
 * Replaces each top-level SET or SYMBOL field of a paragraph (complex fldChar span or
 * w:fldSimple) by what Word shows for it: nothing, or the symbol's run. Other fields stay.
 */
export function inlineComputedFieldResults(xml: string): string {
  if (!COMPUTED_RE.test(xml)) return xml
  let out = ''
  let cursor = 0
  let depth = 0
  let spanStart = -1
  let m: RegExpExecArray | null
  FLD_CHAR_RE.lastIndex = 0
  while ((m = FLD_CHAR_RE.exec(xml)) !== null) {
    const kind = m[1] ?? m[2]
    if (kind === 'begin') {
      if (depth === 0) spanStart = runStartBefore(xml, m.index)
      depth++
      continue
    }
    depth = Math.max(0, depth - 1)
    if (depth !== 0 || spanStart < cursor) continue
    const spanEnd = xml.indexOf('</w:r>', m.index) + '</w:r>'.length
    const span = xml.slice(spanStart, spanEnd)
    // the instruction is the text before the first nested begin or the separator
    const head = span.split(/<w:fldChar\b[^>]*\bw:fldCharType=(?:"separate"|'separate')/)[0]
    const instr = decodeEntities(
      Array.from(head.matchAll(/<w:instrText[^>]*>([\s\S]*?)<\/w:instrText>/g), (x) => x[1]).join(
        '',
      ),
    )
    const rPr = firstElement(span, 'w:rPr')
    const result = computedResult(instr, rPr)
    if (result !== null) {
      out += xml.slice(cursor, spanStart) + result
      cursor = spanEnd
    }
    spanStart = -1
  }
  out += xml.slice(cursor)
  return out.replace(FLD_SIMPLE_RE, (whole, instr: string) => {
    const rPr = firstElement(whole, 'w:rPr')
    return computedResult(decodeEntities(instr), rPr) ?? whole
  })
}
