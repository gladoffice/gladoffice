// SPDX-License-Identifier: Apache-2.0
// A face's descriptors read from its outlines (docs/spec/fonts.md, Identify a font); run by
// tools/font-shapes/make.ts, never in the app.
import type { DrawnFont } from './drawn'
import { boundsOf, fill } from './raster'
import { EM, FIELDS, FULL, LETTERS } from './shapes'

const BOX = 60

/** the values of `letters`; the others stay 0, and a word with one of them says nothing of the face */
export function valuesOf(font: DrawnFont, letters = LETTERS): Int16Array {
  const values = new Int16Array(LETTERS.length * FIELDS)
  for (const letter of letters) {
    const outline = font.outline(letter)
    if (!outline.length) continue
    const [x0, y0, x1, y1] = boundsOf(outline)
    const inked = fill(outline, [0, 0, BOX, BOX], BOX, BOX).data.reduce((sum, v) => sum + v, 0)
    const em = (v: number) => Math.round((v * EM) / font.unitsPerEm)
    values.set(
      [
        em(font.advance(letter)),
        em(x0),
        em(x1 - x0),
        em(y0),
        em(y1),
        Math.round((inked * FULL) / BOX ** 2),
      ],
      LETTERS.indexOf(letter) * FIELDS,
    )
  }
  return values
}
