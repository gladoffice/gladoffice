// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { TextSpec } from '../src/text/commit'
import { textSvg } from '../src/text/svg'

const a = (x: number, y: number) => ({ x, y, in: null, out: null, smooth: false })

describe('text as an SVG', () => {
  it('the SVG of text on a path holds only the characters that fit', () => {
    const spec: TextSpec = {
      x: 0,
      y: 0,
      value: 'AV',
      font: 'Noto Sans',
      size: 48,
      bold: false,
      color: '#000000',
      box: { extra: {}, css: '' },
      path: { path: { closed: false, anchors: [a(10, 50), a(57, 50)] }, offset: 0 },
    }
    // each character 30 px wide: the second would end 60 px along a 47 px path
    const svg = textSvg(spec, 100, 100, {
      families: (font) => [font],
      faces: (text, style) => [{ text, family: style.font }],
      slanted: () => false,
      measure: (text, style) => ({
        width: 30 * [...text].length,
        ascent: style.size * 0.8,
        descent: style.size * 0.2,
      }),
    })
    expect(svg).not.toContain('textPath')
    const texts = [...svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map((m) => m[1])
    expect(texts).toEqual(['A'])
    expect(svg).toContain('transform="translate(10 50) rotate(0)"')
  })
})
