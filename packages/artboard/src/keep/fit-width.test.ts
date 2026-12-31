// SPDX-License-Identifier: Apache-2.0
// Text measured without a browser takes its font width into account (docs/spec/editors.md,
// Font width and variable axes).
import { expect, it } from 'vitest'
import { layoutText } from '../agent/critic-base'
import { estimateLayouter } from '../agent/critic-layouter'
import { estimateTextHeight as storedEstimate } from '../components/responsive/measure'
import { estimateTextHeight } from '../layout/cut'
import { createText } from '../utils/factory'
import { inkOf } from '../video/motion-frame'
import { cssFont, estimateMeasurer, textLayout } from './fit'

const LATIN = 'Quarterly growth in Europe and in the rest of the world'
const text = (fontStretch?: number, fontFamily = 'Archivo', value = LATIN) =>
  createText({ text: value, fontFamily, fontStretch, fontSize: 40, width: 700, height: 200 })
const natural = (el: ReturnType<typeof text>) => textLayout(el, estimateMeasurer).width

it('the canvas font names the next wider step of a width the family has', () => {
  const font = (stretch?: number, family = 'Archivo') =>
    cssFont({
      italic: true,
      fontWeight: 700,
      fontSize: 20,
      fontFamily: family,
      fontStretch: stretch ?? 100,
    })
  expect(font(75)).toMatch(/^italic 700 condensed 20px /)
  expect(font(80)).toMatch(/^italic 700 semi-condensed 20px /)
  expect(font(62)).toMatch(/^italic 700 extra-condensed 20px /)
  expect(font(110)).toMatch(/^italic 700 semi-expanded 20px /)
  // Archivo's axis ends at 125 %
  expect(font(180)).toMatch(/^italic 700 expanded 20px /)
  expect(font()).toMatch(/^italic 700 20px /)
  // no width axis: browsers draw the normal width
  expect(font(75, 'Inter')).toMatch(/^italic 700 20px /)
})

it('kept content is estimated at its font width', () => {
  const plain = natural(text())
  expect(natural(text(75)) / plain).toBeCloseTo(0.75, 2)
  expect(natural(text(125)) / plain).toBeCloseTo(1.25, 2)
  expect(natural(text(75, 'Inter'))).toBeCloseTo(natural(text(100, 'Inter')))
  // a run's own width counts, for its run only
  const mixed = text()
  mixed.paragraphs = [{ runs: [{ text: LATIN, fontStretch: 75 }, { text: LATIN }] }]
  expect(natural(mixed) / plain).toBeCloseTo(1.75, 2)
  // Chinese is drawn by a family without the axis
  const han = '季度增长欧洲以及世界其他地区'
  expect(natural(text(75, 'Archivo', han))).toBeCloseTo(natural(text(100, 'Archivo', han)))
})

it('every text estimate knows the font width', () => {
  const lines = (stretch?: number) =>
    layoutText({ ...text(stretch), wrap: false }, estimateLayouter).paras[0]!.width
  expect(lines(75) / lines()).toBeCloseTo(0.75, 2)

  const wide = { ...text(125), width: 1150 }
  const narrow = { ...text(75), width: 1150 }
  expect(estimateTextHeight(wide, 1150)).toBeGreaterThan(estimateTextHeight(narrow, 1150))
  // Arabic is drawn by a fallback font, at its own width
  const arabic = (stretch?: number) =>
    estimateTextHeight({ ...text(stretch, 'Archivo', 'مرحبا'), fontSize: 100 }, 208)
  expect(arabic(75)).toBe(arabic())
  expect(storedEstimate(wide, 1300, 40)).toBeGreaterThan(storedEstimate(narrow, 1300, 40))

  const ink = (stretch?: number) => {
    const [x0, , x1] = inkOf({ ...text(stretch), wrap: false })
    return x1 - x0
  }
  expect(ink(75) / ink()).toBeCloseTo(0.75, 2)
})
