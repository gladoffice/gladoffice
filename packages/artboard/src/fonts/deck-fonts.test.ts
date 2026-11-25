// SPDX-License-Identifier: Apache-2.0
// Fonts embedded in a deck (docs/spec/pptx-embedded-fonts.md, Drawing with them).
import { afterEach, describe, expect, it } from 'vitest'
import { createText } from '../utils/factory'
import { isDeckFont, registerDeckFonts, resetDeckFonts } from './deck-fonts'
import { deckFontSubstitutions } from './loader'
import { pdfFonts } from './pdf-faces'

afterEach(() => resetDeckFonts())

/** A FontFace stand-in: records what it was given; bytes starting with 0 are rejected. */
class FakeFace {
  static made: FakeFace[] = []
  constructor(
    readonly family: string,
    readonly source: ArrayBuffer,
    readonly descriptors: FontFaceDescriptors,
  ) {
    FakeFace.made.push(this)
  }
  load() {
    return new Uint8Array(this.source)[0] === 0
      ? Promise.reject(new Error('OTS'))
      : Promise.resolve(this)
  }
}

const face = (family: string, bold = false, italic = false, first = 1) => ({
  family,
  bold,
  italic,
  bytes: new Uint8Array([first, 2, 3]),
})

describe('deck fonts', () => {
  it('deck fonts register as faces of their families, bold and italic apart', async () => {
    FakeFace.made = []
    const added: unknown[] = []
    const families = await registerDeckFonts(
      [face('TT Commons Pro'), face('TT Commons Pro', true), face('TT Commons Pro', false, true)],
      { add: (f) => void added.push(f) },
      FakeFace as never,
    )
    expect(families).toEqual(['TT Commons Pro'])
    expect(added).toHaveLength(3)
    expect(FakeFace.made.map((f) => [f.family, f.descriptors.weight, f.descriptors.style])).toEqual(
      [
        ['TT Commons Pro', '400', 'normal'],
        ['TT Commons Pro', '700', 'normal'],
        ['TT Commons Pro', '400', 'italic'],
      ],
    )
    // the face holds its own copy of the bytes
    expect(new Uint8Array(FakeFace.made[0]!.source)).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('a deck font the browser rejects is skipped', async () => {
    const added: unknown[] = []
    const families = await registerDeckFonts(
      [face('Broken', false, false, 0), face('Fine')],
      { add: (f) => void added.push(f) },
      FakeFace as never,
    )
    expect(families).toEqual(['Fine'])
    expect(added).toHaveLength(1)
    expect(isDeckFont('Broken')).toBe(false)
  })

  it('an embedded family is neither loaded nor listed as missing', async () => {
    const doc = {
      pages: [
        {
          id: 'p',
          background: '#fff',
          elements: [
            createText({ text: 'a', fontFamily: 'TT Commons Pro' }),
            createText({ text: 'b', fontFamily: 'Calibri' }),
          ],
        },
      ],
    }
    const calibri = { fontFamily: 'Calibri', fontWeight: '400', fontStyle: 'normal' } as never
    expect((await deckFontSubstitutions(doc)).filter((f) => !f.sameWidths)).toEqual([
      { family: 'TT Commons Pro', face: null, sameWidths: false },
    ])
    // Calibri draws in Carlito, and its text becomes PDF text in that face
    expect((await pdfFonts(doc.pages)).choose(calibri)).not.toEqual([])
    await registerDeckFonts(
      [face('TT Commons Pro'), face('Calibri')],
      { add() {} },
      FakeFace as never,
    )
    expect(await deckFontSubstitutions(doc)).toEqual([])
    expect(isDeckFont('Calibri')).toBe(true)
    // the deck's own Calibri wins: its text stays in the page picture, in its own look
    const fonts = await pdfFonts(doc.pages)
    expect(fonts.choose(calibri)).toEqual([])
    expect(fonts.missing).toEqual(['Calibri', 'TT Commons Pro'])
  })
})
