// SPDX-License-Identifier: Apache-2.0
// fontkit's Indic shaper in Node (src/faces.ts, loadFontkit; docs/spec/fonts.md, Shaping).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { loadFontkit } from '../src/faces'
import { shapeText } from '../src/shaping'

const hosted = resolve(import.meta.dirname, '../../fonts/hosted')

/** each glyph's characters, in the order the layout draws them */
async function shaped(face: string, text: string): Promise<string[]> {
  const fontkit = await loadFontkit()
  const font = fontkit.create(readFileSync(resolve(hosted, face)))
  return font.layout(text).glyphs.map((glyph) => String.fromCodePoint(...glyph.codePoints))
}

it('a fontkit layout of Devanagari reorders the vowel sign i before its consonant', async () => {
  expect(await shaped('notosansdevanagari/3b3cae4d2600cb50.woff2', 'दुनिया')).toEqual([
    'दु',
    'ि',
    'न',
    'य',
    'ा',
  ])
})

it('shaped Hindi and Thai glyphs carry their word in reading order', async () => {
  const fontkit = await loadFontkit()
  for (const [face, words] of [
    // the vowel i drawn before its consonant, a repha drawn after its syllable, conjuncts, a joiner
    [
      'notosansdevanagari/3b3cae4d2600cb50.woff2',
      ['हिन्दी', 'शक्ति', 'रिपोर्ट', 'कर्मों', 'क्षेत्र', 'क्\u200dष'],
    ],
    ['notosansthai/1f5a173641bbcb3c.woff2', ['น้ำใจ', 'ที่ยิ่งใหญ่']],
  ] as const) {
    const font = fontkit.create(readFileSync(resolve(hosted, face)))
    for (const word of words) {
      const { glyphs } = shapeText(font, word, 'ltr')
      expect(glyphs.map((glyph) => glyph.text).join('')).toBe(word)
      // a glyph with a width and no text would read back as a space
      expect(glyphs.filter((glyph) => glyph.xAdvance && !glyph.text)).toEqual([])
    }
  }
})

it('a fontkit layout of Bengali reorders the vowel sign i before its consonant', async () => {
  expect(await shaped('notosansbengali/4ccdc6269af75817.woff2', 'কি')).toEqual(['ি', 'ক'])
})
