// SPDX-License-Identifier: Apache-2.0
// What an export leaves out of a block's text (types.ts, Block.leftOut).
import { tagAttr } from '../parse-fields'
import { onOffTagIn, plainText } from '../parse-xml-text'
import type { Block, StyleInfo } from '../types'

/** a w:del run wrapper with its content (not the self-closing paragraph-mark w:del in pPr/rPr) */
const DEL_WRAPPER_RE = /<w:del(?:\s[^>]*)?(?<!\/)>[\s\S]*?<\/w:del>/g
const MOVED_AWAY_RE = /<w:moveFrom(?:\s[^>]*)?(?<!\/)>[\s\S]*?<\/w:moveFrom>/g
/** a run's start with its own properties, then what stands before a run nested in it */
const RUN_RE =
  /(<w:r(?:\s[^>]*)?>\s*(?:<w:rPr>([\s\S]*?)<\/w:rPr>)?)((?:(?!<w:r[\s>]|<\/w:r>)[\s\S])*)/g

/** The hidden and moved-away pieces of the text (plainText) of a block, in order. */
export function leftOutText(source: string, styles?: Map<string, StyleInfo>): Block['leftOut'] {
  // noncharacters mark the pieces: U+FDD0 moved away, U+FDD1 hidden, U+FDD2 the end
  const mark = (xml: string, start: string) =>
    xml.replace(
      /(<w:t(?:\s[^>]*)?>\s*)([^<\s](?:[^<]*[^<\s])?)/g,
      (_match, open: string, words: string) => `${open}${start}${words}\uFDD2`,
    )
  const vanishOf = (styleId = '') => styles?.get(styleId)?.display?.vanish
  const inherited = /^<w:p[\s>]/.test(source) && vanishOf(tagAttr(source, 'w:pStyle', 'w:val'))
  const text = plainText(
    source
      .replace(DEL_WRAPPER_RE, '')
      .replace(/<w:rPrChange[\s>][\s\S]*?<\/w:rPrChange>/g, '')
      .replace(MOVED_AWAY_RE, (xml) => mark(xml, '\uFDD0'))
      .replace(RUN_RE, (run, start: string, rPr = '', content: string) => {
        const vanish =
          onOffTagIn(rPr, 'w:vanish') ?? vanishOf(tagAttr(rPr, 'w:rStyle', 'w:val')) ?? inherited
        // a style separator (w:specVanish) stays visible
        return vanish && !onOffTagIn(rPr, 'w:specVanish') ? start + mark(content, '\uFDD1') : run
      }),
  )
  let last = ''
  const pieces = text.split(/(?=[\uFDD0\uFDD1])|\uFDD2/).flatMap((part) => {
    const before = last.slice(-8)
    last = /^[\uFDD0\uFDD1]/.test(part) ? '' : part
    if (last === part || part.length < 2) return []
    return [{ text: part.slice(1), before, hidden: part.startsWith('\uFDD1') }]
  })
  return pieces.length ? pieces : undefined
}
