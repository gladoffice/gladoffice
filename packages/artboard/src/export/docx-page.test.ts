// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { LineElement, ShapeElement } from '../types'
import {
  boxToPt,
  buildChar,
  flatHex,
  isPlainRect,
  newlineChar,
  plainLineAxis,
  rectPath,
  ruleKeepsWithText,
  segmentPath,
  type CharStyle,
} from './docx-page'
import { firstFamily } from '../text/runs'

const LETTER_H = 1056

const shape = (over: Partial<ShapeElement> = {}): ShapeElement => ({
  id: 's',
  type: 'shape',
  x: 0,
  y: 0,
  width: 100,
  height: 50,
  rotation: 0,
  opacity: 1,
  shapeId: 'rect',
  fill: '#1f4e79',
  strokeWidth: 0,
  ...over,
})

const line = (over: Partial<LineElement> = {}): LineElement => ({
  id: 'l',
  type: 'line',
  x: 0,
  y: 0,
  width: 200,
  height: 4,
  rotation: 0,
  opacity: 1,
  stroke: '#000000',
  strokeWidth: 1,
  strokeStyle: 'solid',
  startCap: 'none',
  endCap: 'none',
  ...over,
})

const style: CharStyle = {
  family: 'Source Sans 3',
  weight: 600,
  italic: false,
  sizePx: 16,
  color: '1F2933',
  letterSpacingPx: 0,
  ascent: 16,
  descent: 4,
}

describe('docx page units', () => {
  it('turns page px (y down) into PDF points (y up) at 96 dpi', () => {
    // a Letter page: 816 × 1056 px is 612 × 792 pt
    expect(boxToPt({ left: 0, top: 0, right: 816, bottom: 1056 }, LETTER_H)).toEqual({
      x0: 0,
      x1: 612,
      y0: 0,
      y1: 792,
    })
    // a box at the top left lands at the top of the PDF page
    expect(boxToPt({ left: 40, top: 20, right: 80, bottom: 60 }, LETTER_H)).toEqual({
      x0: 30,
      x1: 60,
      y0: 747,
      y1: 777,
    })
  })

  it('flattens colours and opacity over the paper', () => {
    expect(flatHex('#1f4e79')).toBe('1F4E79')
    expect(flatHex('rgb(255, 0, 0)', 0.5)).toBe('FF8080')
    expect(flatHex('#000000', 0.5, '#2E6E5C')).toBe('17372E')
    expect(flatHex('transparent')).toBeNull()
    expect(flatHex('rgba(0, 0, 0, 0)')).toBeNull()
  })

  it("reads the design's own family from a CSS font stack", () => {
    expect(firstFamily(`"Source Sans 3", "Noto Sans", sans-serif`)).toBe('Source Sans 3')
    expect(firstFamily(`'Lora', serif`)).toBe('Lora')
    expect(firstFamily('Arial')).toBe('Arial')
  })
})

describe('docx page paths', () => {
  it('maps a filled, outlined rectangle to one closed path', () => {
    const p = rectPath(
      { x0: 10, y0: 20, x1: 110, y1: 70 },
      { fill: 'E7DABF', stroke: '9E3E27', strokeWidthPt: 1.5, z: 3 },
    )
    expect(p).toMatchObject({
      filled: true,
      stroked: true,
      fillColor: 'E7DABF',
      strokeColor: '9E3E27',
      strokeWidth: 1.5,
      z: 3,
    })
    expect(p.subpaths[0]).toMatchObject({ closed: true, hasCurves: false })
    expect(p.subpaths[0]!.points).toEqual([
      { x: 10, y: 20 },
      { x: 110, y: 20 },
      { x: 110, y: 70 },
      { x: 10, y: 70 },
    ])
    expect(rectPath({ x0: 0, y0: 0, x1: 1, y1: 1 }, { fill: 'FFFFFF', z: 0 }).stroked).toBe(false)
  })

  it('maps a rule to a stroked two-point segment', () => {
    const p = segmentPath({ x: 0, y: 5 }, { x: 100, y: 5 }, '598481', 0.75, 7)
    expect(p).toMatchObject({
      filled: false,
      stroked: true,
      strokeColor: '598481',
      strokeWidth: 0.75,
    })
    expect(p.subpaths[0]!.points).toHaveLength(2)
  })

  it('keeps only plain solid rectangles as paths', () => {
    expect(isPlainRect(shape())).toBe(true)
    expect(isPlainRect(shape({ rotation: 180 }))).toBe(true)
    // outline-only frames and check boxes, other shapes, effects: pictures
    expect(isPlainRect(shape({ fill: 'transparent', stroke: '#000', strokeWidth: 1.5 }))).toBe(
      false,
    )
    expect(isPlainRect(shape({ shapeId: 'circle' }))).toBe(false)
    expect(isPlainRect(shape({ rotation: 30 }))).toBe(false)
    expect(isPlainRect(shape({ stroke: '#000', strokeWidth: 2, strokeKind: 'brush' }))).toBe(false)
    expect(isPlainRect(shape({ shadow: { x: 2, y: 2, blur: 4, color: '#0004' } }))).toBe(false)
    expect(
      isPlainRect(
        shape({
          fill: {
            type: 'linear',
            angle: 90,
            stops: [
              { color: '#fff', offset: 0 },
              { color: '#000', offset: 1 },
            ],
          },
        }),
      ),
    ).toBe(false)
  })

  it('keeps straight solid lines as rules', () => {
    expect(plainLineAxis(line())).toBe('h')
    expect(plainLineAxis(line({ rotation: 90 }))).toBe('v')
    expect(plainLineAxis(line({ rotation: 180 }))).toBe('h')
    expect(plainLineAxis(line({ rotation: 45 }))).toBeNull()
    expect(plainLineAxis(line({ strokeStyle: 'dashed' }))).toBeNull()
    expect(plainLineAxis(line({ endCap: 'arrow' }))).toBeNull()
    // drawn and compound lines go into the page picture
    expect(plainLineAxis(line({ strokeKind: 'chalk' }))).toBeNull()
    expect(plainLineAxis(line({ strokeCompound: 'dbl' }))).toBeNull()
  })

  it('keeps a rule as a path only next to the text it belongs to', () => {
    const heading = { left: 60, top: 100, right: 300, bottom: 120 }
    // a rule right under a heading it spans: a paragraph border
    expect(ruleKeepsWithText({ left: 60, top: 126, right: 320, bottom: 127 }, [heading])).toBe(true)
    // a page frame's edge far wider than any text near it: a picture
    expect(ruleKeepsWithText({ left: 20, top: 70, right: 790, bottom: 72 }, [heading])).toBe(false)
    // writing lines with no text close by: pictures
    expect(ruleKeepsWithText({ left: 60, top: 300, right: 300, bottom: 301 }, [heading])).toBe(
      false,
    )
    // a vertical rule between two columns of text
    const left = { left: 60, top: 400, right: 380, bottom: 600 }
    const right = { left: 420, top: 400, right: 760, bottom: 600 }
    const divider = { left: 399, top: 400, right: 400, bottom: 600 }
    expect(ruleKeepsWithText(divider, [left, right])).toBe(true)
    expect(ruleKeepsWithText(divider, [left])).toBe(false)
  })
})

describe('docx page characters', () => {
  it('builds a character from its laid-out box', () => {
    // a 16 px glyph whose text box is 20 px tall: the baseline sits at 16 / (16 + 4)
    const c = buildChar(
      {
        text: 'H',
        left: 100,
        top: 200,
        right: 112,
        bottom: 220,
        ink: { ascent: 11, descent: 0, left: -1, right: 10 },
      },
      { ...style, objectId: 4 },
      LETTER_H,
      9,
    )
    expect(c.code).toBe(0x48)
    expect(c.script).toBe('latin')
    expect(c.fontFamily).toBe('Source Sans 3')
    expect(c.fontWeight).toBe(600)
    expect(c.fontSize).toBe(12)
    expect(c.originX).toBe(75)
    expect(c.originY).toBeCloseTo((LETTER_H - 216) * 0.75)
    expect(c.looseBox).toEqual({
      x0: 75,
      x1: 84,
      y0: (LETTER_H - 220) * 0.75,
      y1: (LETTER_H - 200) * 0.75,
    })
    // the ink box is tighter than the text box
    expect(c.box.x0).toBeCloseTo(75.75)
    expect(c.box.x1).toBeCloseTo(82.5)
    expect(c.box.y1 - c.box.y0).toBeCloseTo(11 * 0.75)
    expect(c.textObjId).toBe(4)
    expect(c.sourceParagraph).toBe(9)
    // the loose box is the font's ascent plus descent: pdf2docx keeps the declared size
    expect((c.looseBox.y1 - c.looseBox.y0) / c.fontSize).toBeGreaterThanOrEqual(0.9)
  })

  it('leaves letter spacing out of the loose box', () => {
    const c = buildChar(
      { text: 'A', left: 0, top: 0, right: 14, bottom: 20 },
      { ...style, letterSpacingPx: 2 },
      LETTER_H,
    )
    expect(c.looseBox.x1 - c.looseBox.x0).toBe(9)
  })

  it('collapses the ink box of a space onto the baseline row', () => {
    const c = buildChar(
      {
        text: ' ',
        left: 0,
        top: 0,
        right: 4,
        bottom: 20,
        ink: { ascent: 0, descent: 0, left: 0, right: 0 },
      },
      style,
      LETTER_H,
    )
    expect(c.box.y1).toBe(c.box.y0)
    expect(c.script).toBe('common')
  })

  it('carries styles and links', () => {
    const c = buildChar(
      { text: 'é', left: 0, top: 0, right: 8, bottom: 20 },
      { ...style, underline: true, highlight: 'FFFF00', href: 'https://example.com' },
      LETTER_H,
    )
    expect(c).toMatchObject({ underline: true, highlight: 'FFFF00', href: 'https://example.com' })
    expect(c.strike).toBeUndefined()
  })

  it('ends a line with a real newline glyph after the last character', () => {
    const c = buildChar({ text: 'x', left: 0, top: 0, right: 8, bottom: 20 }, style, LETTER_H, 2)
    const n = newlineChar(c)
    expect(n.code).toBe(0x0a)
    expect(n.isGenerated).toBe(false)
    expect(n.originX).toBe(c.looseBox.x1)
    expect(n.sourceParagraph).toBe(2)
  })
})
