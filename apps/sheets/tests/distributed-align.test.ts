// SPDX-License-Identifier: Apache-2.0
// Excel's distributed alignment (src/renderer/distributed-align.ts; docs/spec/editors.md →
// Distributed alignment): the layout math, and the grid drawing a cell with it.
import { describe, expect, it } from 'vitest'
import { FontCache } from '@univerjs/engine-render'

import {
  drawDistributedCell,
  HT_DISTRIBUTED,
  layoutDistributed,
  lineTops,
  placeLine,
  splitUnits,
  wrapDistributed,
  type DistributedLayout,
} from '../src/renderer/distributed-align'

/** 6 px per character, 10 px per CJK character. */
const CJK_TEST = new RegExp('[\\u3000-\\u9FFF]')
const measure = (text: string) =>
  [...text].reduce((width, char) => width + (CJK_TEST.test(char) ? 10 : 6), 0)

const base: DistributedLayout = {
  text: '',
  width: 100,
  height: 20,
  inset: { left: 0, right: 0, top: 0, bottom: 0 },
  align: 'distributed',
  justifyLastLine: false,
  vertical: 'bottom',
  lineHeight: 15,
  measure,
}

const xs = (units: readonly { x: number }[]) => units.map((unit) => unit.x)

describe('distributed layout', () => {
  it('a Latin line puts its first word at the left edge and its last at the right', () => {
    const units = placeLine('Aligned text', 100, measure, 'distributed')
    expect(units.map((unit) => unit.text)).toEqual(['Aligned', 'text'])
    expect(units[0]!.x).toBe(0)
    expect(units[1]!.x + units[1]!.width).toBe(100)
    const three = placeLine('a bb ccc', 100, measure, 'distributed')
    // equal gaps: (100 - 36) / 2
    expect(xs(three)).toEqual([0, 38, 82])
  })

  it('a single word is centred', () => {
    expect(placeLine('Total', 100, measure, 'distributed')).toEqual([
      { text: 'Total', x: 35, width: 30 },
    ])
    expect(placeLine('12345', 100, measure, 'distributed', true)[0]!.x).toBe(35)
  })

  it('CJK text spreads one character at a time', () => {
    expect(splitUnits('氏名 Name表')).toEqual(['氏', '名', 'Name', '表'])
    const units = placeLine('東京都', 100, measure, 'distributed')
    expect(xs(units)).toEqual([0, 45, 90])
  })

  it('the indent narrows the line on both sides', () => {
    const [line] = layoutDistributed({
      ...base,
      text: '東京都',
      inset: { left: 16, right: 16, top: 0, bottom: 0 },
    })
    expect(line!.units[0]!.x).toBe(16)
    const last = line!.units[2]!
    expect(last.x + last.width).toBe(84)
  })

  it('justifyLastLine puts half a gap before the first unit and after the last', () => {
    const units = placeLine('東京都', 100, measure, 'distributed', true)
    // gap = (100 - 30) / 3; each character centred in a third of the line
    const gap = 70 / 3
    expect(units[0]!.x).toBeCloseTo(gap / 2)
    expect(units[1]!.x - (units[0]!.x + 10)).toBeCloseTo(gap)
    expect(100 - (units[2]!.x + 10)).toBeCloseTo(gap / 2)
  })

  it('distributed text wraps at the cell width and every line is spread', () => {
    expect(wrapDistributed('one two three four', 60, measure)).toEqual(['one two', 'three four'])
    expect(wrapDistributed('一二三四五六七', 40, measure)).toEqual(['一二三四', '五六七'])
    expect(wrapDistributed('ab\ncd', 100, measure)).toEqual(['ab', 'cd'])
    // a word wider than the line breaks between characters
    expect(wrapDistributed('abcdefghij', 30, measure)).toEqual(['abcde', 'fghij'])
    const lines = layoutDistributed({ ...base, width: 60, text: 'one two three four' })
    for (const line of lines) {
      const last = line.units[line.units.length - 1]!
      expect(line.units[0]!.x).toBe(0)
      expect(last.x + last.width).toBe(60)
    }
  })

  it('vertical distributed puts the first line at the top and the last at the bottom', () => {
    expect(lineTops(3, 10, 70, 'distributed')).toEqual([0, 30, 60])
    const lines = layoutDistributed({
      ...base,
      text: 'a\nb\nc',
      align: 'left',
      vertical: 'distributed',
      height: 74,
      inset: { left: 2, right: 2, top: 0, bottom: 2 },
      lineHeight: 12,
    })
    expect(lines.map((line) => line.top)).toEqual([0, 30, 60])
    // a trailing paragraph break (a rich-text cell's display text) adds no line
    expect(layoutDistributed({ ...base, text: 'a\nb\n', vertical: 'distributed' })).toHaveLength(2)
    expect(lines[0]!.units[0]!.x).toBe(2)
  })

  it('vertical distributed centres a single line', () => {
    expect(lineTops(1, 10, 70, 'distributed')).toEqual([30])
    // more lines than fit stack from the top
    expect(lineTops(3, 30, 70, 'distributed')).toEqual([0, 30, 60])
  })

  it('the grid draws a distributed cell unit by unit', () => {
    ;(FontCache as unknown as { _context: unknown })._context = {
      font: '',
      measureText: (text: string) => ({
        width: measure(text),
        fontBoundingBoxAscent: 12,
        fontBoundingBoxDescent: 3,
        actualBoundingBoxAscent: 12,
        actualBoundingBoxDescent: 3,
      }),
    }
    const drawn: [string, number, number][] = []
    const ctx = {
      font: '',
      fillStyle: '' as unknown,
      save() {},
      restore() {},
      fillText: (text: string, x: number, y: number) => drawn.push([text, x, y]),
    }
    const handled = drawDistributedCell(ctx, {
      startX: 200,
      endX: 304,
      startY: 40,
      endY: 60,
      fontCache: {
        cellData: { v: 'Aligned text', t: 1 },
        style: { ht: HT_DISTRIBUTED, cl: { rgb: '#123456' } },
        fontString: '11pt test-font-distributed',
        vertexAngle: 0,
      },
    })
    expect(handled).toBe(true)
    expect(ctx.fillStyle).toBe('#123456')
    // default padding 2 px on each side, in cell coordinates
    expect(drawn.map(([text]) => text)).toEqual(['Aligned', 'text'])
    expect(drawn[0]![1]).toBe(2)
    expect(drawn[1]![1] + measure('text')).toBe(102)
  })
})
