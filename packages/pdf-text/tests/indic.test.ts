// SPDX-License-Identifier: Apache-2.0
// fontkit's Indic shaper in Node (src/faces.ts, loadFontkit; docs/spec/fonts.md, Shaping).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { loadFontkit } from '../src/faces'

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

it('a fontkit layout of Bengali reorders the vowel sign i before its consonant', async () => {
  expect(await shaped('notosansbengali/4ccdc6269af75817.woff2', 'কি')).toEqual(['ি', 'ক'])
})
