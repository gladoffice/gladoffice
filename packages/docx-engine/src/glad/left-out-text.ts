// SPDX-License-Identifier: Apache-2.0
// What an export leaves out of the text of a block or a note (types.ts, Block.leftOut).
import { tagAttr } from '../parse-fields'
import { onOffTagIn, plainText } from '../parse-xml-text'
import type { Block, StyleDisplay } from '../types'
import type { LeftOutText } from './model'

/** a w:del run wrapper with its content (not the self-closing paragraph-mark w:del in pPr/rPr) */
const DEL_WRAPPER_RE = /<w:del(?:\s[^>]*)?(?<!\/)>[\s\S]*?<\/w:del>/g
const MOVED_AWAY_RE = /<w:moveFrom(?:\s[^>]*)?(?<!\/)>[\s\S]*?<\/w:moveFrom>/g
/** a run's start with its own properties, then what stands before a run nested in it */
const RUN_RE =
  /(<w:r(?:\s[^>]*)?>\s*(?:<w:rPr>([\s\S]*?)<\/w:rPr>)?)((?:(?!<w:r[\s>]|<\/w:r>)[\s\S])*)/g

const NOTE_MARK_RE = /<w:(foot|end)noteReference\s[^>]*?w:id=["'](\d+)["'][^>]*>/g

/** The hidden and moved-away pieces and the note marks of the text (plainText) of a block, in order. */
export const leftOutText = (source: string, styles?: DisplayStyles): Block['leftOut'] =>
  leftOutPieces(plainText(markLeftOut(source, styles)))

export type DisplayStyles = ReadonlyMap<string, { display?: StyleDisplay }>

/**
 * The source of a paragraph or block with its hidden and moved-away words between
 * noncharacters: U+FDD0 moved away, U+FDD1 hidden, U+FDD2 the end; a note's mark as U+FDD3
 * with its kind and id.
 */
export function markLeftOut(source: string, styles?: DisplayStyles): string {
  const mark = (xml: string, start: string) =>
    xml.replace(
      /(<w:t(?:\s[^>]*)?>\s*)([^<\s](?:[^<]*[^<\s])?)/g,
      (_match, open: string, words: string) => `${open}${start}${words}\uFDD2`,
    )
  const vanishOf = (styleId = '') => styles?.get(styleId)?.display?.vanish
  const inherited = /^<w:p[\s>]/.test(source) && vanishOf(tagAttr(source, 'w:pStyle', 'w:val'))
  return source
    .replace(DEL_WRAPPER_RE, '')
    .replace(/<w:rPrChange[\s>][\s\S]*?<\/w:rPrChange>/g, '')
    .replace(MOVED_AWAY_RE, (xml) => mark(xml.replace(NOTE_MARK_RE, ''), '\uFDD0'))
    .replace(RUN_RE, (run, start: string, rPr = '', content: string) => {
      const vanish =
        onOffTagIn(rPr, 'w:vanish') ?? vanishOf(tagAttr(rPr, 'w:rStyle', 'w:val')) ?? inherited
      // a style separator (w:specVanish) stays visible
      return vanish && !onOffTagIn(rPr, 'w:specVanish')
        ? start + mark(content, '\uFDD1')
        : run.replace(NOTE_MARK_RE, '<w:t>\uFDD3$1note $2\uFDD2</w:t>')
    })
}

/** The pieces a text read from a marked source (markLeftOut) has. */
export function leftOutPieces(text: string): LeftOutText[] | undefined {
  let last = ''
  const pieces = text.split(/(?=[\uFDD0\uFDD1\uFDD3])|\uFDD2/).flatMap((part): LeftOutText[] => {
    const before = last.slice(-8)
    last = /^[\uFDD0\uFDD1\uFDD3]/.test(part) ? '' : part
    if (last === part || part.length < 2) return []
    const hidden = part.startsWith('\uFDD1')
    if (!part.startsWith('\uFDD3')) return [{ text: part.slice(1), before, hidden }]
    const [kind, id] = part.slice(1).split(' ') as ['footnote' | 'endnote', string]
    return [{ text: '', before, hidden, note: { kind, id } }]
  })
  return pieces.length ? pieces : undefined
}
