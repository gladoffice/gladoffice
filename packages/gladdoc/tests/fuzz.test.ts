// SPDX-License-Identifier: Apache-2.0
// The inline codec under random paragraphs with awkward characters: each one comes back exactly
// through the text form, or is kept as a raw block. Never a silent difference.
import { describe, expect, it } from 'vitest'
import { decodeBlock, encodeBlock, newStats, type Cx } from '../src/blocks'
import { canon } from '../src/canon'
import { blkToLines, parseBlocks } from '../src/gdt'
import { RawStore } from '../src/inline'
import { el, tx, type XEl } from '../src/xml'

let seed = 12345
const rnd = () => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
  return seed / 0x7fffffff
}
const pick = <T>(a: T[]): T => a[Math.floor(rnd() * a.length)]!
const PIECES = [
  'Hello',
  ' ',
  '  ',
  '. ',
  '.',
  '! ',
  '? ',
  '。',
  '！',
  '你好',
  '世界',
  '*',
  '**',
  '{',
  '}',
  '[',
  ']',
  '(',
  ')',
  '\\',
  '⟦',
  '⟧',
  '|',
  '"',
  "'",
  '…',
  '+',
  '~',
  ' x=12345678 ',
  '-',
  '=',
  'URL https://a.b/c?d=e',
  'tab\there',
  'a\nb',
  '“Q.” ',
  '(see 3.) ',
  'e.g. ',
  '1.5',
  '#',
  ':',
  '<&>',
  'Dr. No',
  ' ',
]
const PROPS: (() => XEl[])[] = [
  () => [el('w:b'), el('w:bCs')],
  () => [el('w:i'), el('w:iCs')],
  () => [el('w:u', [['w:val', 'single']])],
  () => [el('w:color', [['w:val', 'FF0000']])],
  () => [el('w:strike')],
  () => [
    el('w:rFonts', [
      ['w:ascii', 'Times New Roman'],
      ['w:hAnsi', 'Times New Roman'],
    ]),
  ],
  () => [el('w:sz', [['w:val', '28']]), el('w:szCs', [['w:val', '28']])],
  () => [el('w:highlight', [['w:val', 'yellow']])],
  () => [el('w:vertAlign', [['w:val', 'superscript']])],
  () => [el('w:rStyle', [['w:val', 'Emphasis']])],
  () => [el('w:caps')],
  () => [el('w:b', [['w:val', '0']]), el('w:bCs', [['w:val', '0']])],
]
function run(): XEl {
  const kids: XEl[] = []
  if (rnd() < 0.6)
    kids.push(
      el(
        'w:rPr',
        [],
        Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => pick(PROPS)()).flat(),
      ),
    )
  let s = ''
  for (let i = 1 + Math.floor(rnd() * 5); i > 0; i--) s += pick(PIECES)
  for (const part of s.split(/(\t|\n)/)) {
    if (part === '\t') kids.push(el('w:tab'))
    else if (part === '\n') kids.push(el('w:br'))
    else if (part) kids.push(el('w:t', rnd() < 0.8 ? [['xml:space', 'preserve']] : [], [tx(part)]))
  }
  return el('w:r', [], kids)
}
function para(): XEl {
  const kids: XEl[] = []
  if (rnd() < 0.3) kids.push(el('w:pPr', [], [el('w:jc', [['w:val', 'center']])]))
  for (let i = 1 + Math.floor(rnd() * 6); i > 0; i--) {
    const r = rnd()
    if (r < 0.15)
      kids.push(
        el(
          'w:hyperlink',
          [
            ['r:id', '@hyperlink!https://example.org/a(b) c?x=1'],
            ['w:history', '1'],
          ],
          [run(), run()],
        ),
      )
    else if (r < 0.2)
      kids.push(
        el('w:bookmarkStart', [['w:name', 'bm' + i]]),
        run(),
        el('w:bookmarkEnd', [['w:name', 'bm' + i]]),
      )
    else if (r < 0.23) kids.push(el('w:r', [], [el('w:footnoteReference', [['w:id', '0abc1234']])]))
    else kids.push(run())
  }
  return el('w:p', [], kids)
}
const cx = (): Cx => ({
  raw: new RawStore(),
  wrap: true,
  part: 'fuzz',
  used: new Set(),
  stats: newStats(),
  headings: { idToLevel: new Map(), levelToId: new Map() },
  paraIds: false,
  log: [],
})

describe('fuzz', () => {
  it('4,000 random paragraphs: every text block comes back exactly, the rest are raw', () => {
    let semantic = 0
    let wrong = 0
    for (let k = 0; k < 4000; k++) {
      const p = para()
      const c = cx()
      const b = encodeBlock(p, c, String(k))
      if (b.kind === 'raw') continue
      semantic++
      const lines: string[] = []
      blkToLines(b, 0, lines)
      // as a file would carry it: a line per sentence, one block per header line
      if (canon(decodeBlock(parseBlocks(lines, 'fuzz')[0]!, c, 'fuzz')) !== canon(p)) wrong++
    }
    expect(wrong).toBe(0)
    expect(semantic).toBeGreaterThan(3600)
  })
})
