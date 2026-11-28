// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { cssFontFamily } from '../src/line-metrics/css-font-family'

it("a PostScript Arial name takes Arial's chain", () => {
  const arial = cssFontFamily('Arial')
  for (const name of ['ArialMT', 'Arial-BoldMT', 'Arial-ItalicMT', 'Arial-BoldItalicMT']) {
    expect(cssFontFamily(name)).toBe(arial.replace(/^'Arial'/, `'${name}'`))
  }
})

it('a PostScript Courier New name takes the monospace chain', () => {
  for (const name of [
    'CourierNewPSMT',
    'CourierNewPS-BoldMT',
    'CourierNewPS-ItalicMT',
    'CourierNewPS-BoldItalicMT',
  ]) {
    expect(cssFontFamily(name)).toBe(
      `'${name}','Menlo','Courier New','Liberation Mono','Noto Sans CJK SC',monospace`,
    )
  }
})
