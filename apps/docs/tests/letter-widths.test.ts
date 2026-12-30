// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as opentype from 'opentype.js'
import { describe, expect, it } from 'vitest'
import { withLetterWidths } from '@gladoffice/fonts/letter-widths'

const file = new Uint8Array(
  readFileSync(join(__dirname, '../../../packages/ui/src/fonts/Carlito-Regular.ttf')),
)
const parse = (bytes: Uint8Array) => opentype.parse(bytes.slice().buffer)

describe('a face with the letter widths of another', () => {
  const plain = parse(file)
  const drawn = parse(withLetterWidths(file, 1.065, { C: 0.686, e: 0.523, i: 0.237, ' ': 0.203 })!)
  const em = (font: opentype.Font, char: string) =>
    font.charToGlyph(char).advanceWidth! / font.unitsPerEm
  const box = (font: opentype.Font, char: string) => {
    const { x1, x2, y1, y2 } = font.charToGlyph(char).getBoundingBox()
    return { width: (x2 - x1) / font.unitsPerEm, height: (y2 - y1) / font.unitsPerEm }
  }

  it('each letter takes the width given, its accented forms too', () => {
    expect(em(drawn, 'C')).toBeCloseTo(0.686, 3)
    expect(em(drawn, 'Ç')).toBeCloseTo(0.686, 3)
    for (const char of 'eéèêë') expect(em(drawn, char)).toBeCloseTo(0.523, 3)
    for (const char of 'iíï') expect(em(drawn, char)).toBeCloseTo(0.237, 3)
    expect(em(drawn, ' ')).toBeCloseTo(0.203, 3)
  })

  it('a glyph drawn from a letter, like the Cyrillic С from C, goes with it', () => {
    expect(em(drawn, '\u0421')).toBeCloseTo(0.686, 3)
  })

  it('a letter is widened, not raised; one without a width is only scaled', () => {
    const k = em(drawn, 'C') / em(plain, 'C')
    expect(box(drawn, 'C').width / box(plain, 'C').width).toBeCloseTo(k, 2)
    for (const char of 'CeéM')
      expect(box(drawn, char).height / box(plain, char).height).toBeCloseTo(1.065, 2)
    expect(em(drawn, 'M') / em(plain, 'M')).toBeCloseTo(1.065, 3)
  })
})
