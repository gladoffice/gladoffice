// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { repaintsEarlierFill } from '../src/rebuild-pptx/rebuild'

const fill = (x0: number, color = 'DDEBF7', alpha?: number) => ({
  box: { x0, y0: 100, x1: x0 + 50, y1: 115 },
  color,
  ...(alpha !== undefined ? { alpha } : {}),
})

describe('pptx rebuild: repeated cell shading', () => {
  it('skips an opaque fill painted again over an identical one', () => {
    // LibreOffice paints a shaded header row twice: A B C A B C
    const fills = [fill(72), fill(122), fill(172), fill(72), fill(122), fill(172)]
    expect(fills.map((_, i) => repaintsEarlierFill(fills as never, i))).toEqual([
      false,
      false,
      false,
      true,
      true,
      true,
    ])
  })

  it('keeps a repeat of another colour, a translucent wash, or one over a fill in between', () => {
    const fills = [
      fill(72),
      fill(72, 'FF0000'),
      fill(72),
      fill(200, 'DDEBF7', 128),
      fill(200, 'DDEBF7', 128),
    ]
    expect(fills.map((_, i) => repaintsEarlierFill(fills as never, i))).toEqual([
      false,
      false,
      false,
      false,
      false,
    ])
  })
})
