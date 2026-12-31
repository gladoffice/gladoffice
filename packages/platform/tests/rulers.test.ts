// SPDX-License-Identifier: Apache-2.0
// docs/spec/agent-editors.md, Render, Rulers; Design critic, Overlay.
import { describe, expect, it } from 'vitest'
import {
  markIssues,
  rulerBands,
  rulerSteps,
  SEVERITY_COLORS,
  withRulers,
  type RgbaImage,
} from '../src/rulers'

function blank(width: number, height: number): RgbaImage {
  return { data: new Uint8ClampedArray(width * height * 4).fill(255), width, height }
}

const px = (img: RgbaImage, x: number, y: number) => {
  const i = (y * img.width + x) * 4
  return [img.data[i], img.data[i + 1], img.data[i + 2]]
}

describe('rulers', () => {
  it('rulers label page units at nice steps and fit the picture limits', () => {
    // a 1920 px slide drawn 1568 px wide: majors at least 70 picture px apart
    const { major, minor } = rulerSteps(1568 / 1920, 1920)
    expect([100, 200, 500]).toContain(major)
    expect(major * (1568 / 1920)).toBeGreaterThanOrEqual(70)
    expect(minor === undefined || Number.isInteger(minor)).toBe(true)
    // a PDF page at 2 px a point
    expect(rulerSteps(2, 842).major).toBe(50)
    const bands = rulerBands(1920, 1080)
    expect(bands.top).toBeLessThan(30)
    expect(bands.left).toBeLessThan(70)
  })

  it('rulers draw a band with ticks and digits and an optional grid', () => {
    const page = blank(400, 200)
    const plain = withRulers(page, { pageWidth: 800, pageHeight: 400 })
    expect(plain.width).toBe(400 + plain.offsetX)
    expect(plain.height).toBe(200 + plain.offsetY)
    expect(plain.ratio).toBe(0.5)
    // the page is copied unchanged
    expect(px(plain, plain.offsetX + 50, plain.offsetY + 50)).toEqual([255, 255, 255])
    // digits are drawn in the top band: some ink there
    let ink = 0
    for (let y = 0; y < plain.offsetY; y++)
      for (let x = plain.offsetX; x < plain.width; x++) if (px(plain, x, y)[0]! < 120) ink++
    expect(ink).toBeGreaterThan(20)
    const gridded = withRulers(page, { pageWidth: 800, pageHeight: 400, grid: true })
    const { major } = rulerSteps(0.5, 800)
    const gx = gridded.offsetX + Math.round(major * 0.5)
    expect(px(gridded, gx, gridded.offsetY + 100)).not.toEqual([255, 255, 255])
    expect(px(plain, gx, plain.offsetY + 100)).toEqual([255, 255, 255])
  })

  it('rulers of a PDF page count up from its bottom left corner', () => {
    // 200 pt high from y 20, 2 px a point: majors each 50, so 50, 100, 150 and 200 up from the bottom
    const page = withRulers(blank(400, 400), {
      pageWidth: 200,
      pageHeight: 200,
      grid: true,
      bottomLeft: { x: 30, y: 20 },
    })
    const line = (x: number, y: number) =>
      px(page, page.offsetX + x, page.offsetY + y).join() !== '255,255,255'
    const rows = Array.from({ length: 400 }, (_, y) => y).filter((y) => line(7, y))
    const columns = Array.from({ length: 400 }, (_, x) => x).filter((x) => line(x, 7))
    expect(rows).toEqual([200, 150, 100, 50].map((y) => (220 - y) * 2))
    expect(columns).toEqual([50, 100, 150, 200].map((x) => (x - 30) * 2))
  })

  it('a label below zero fits its band, and a narrow page keeps its heights', () => {
    const deep = withRulers(blank(400, 400), {
      pageWidth: 200,
      pageHeight: 200,
      bottomLeft: { x: 0, y: -1200 },
    })
    // the band's first columns stay free, so no label is cut at the picture's edge
    for (let y = deep.offsetY; y < deep.height; y++) expect(px(deep, 1, y)).toEqual(px(deep, 1, 2))
    // 160 × 3000 pt drawn 20 × 368 px: the picture's sides are rounded apart
    const receipt = withRulers(blank(20, 368), {
      pageWidth: 160,
      pageHeight: 3000,
      grid: true,
      bottomLeft: { x: 0, y: 0 },
    })
    const y = receipt.offsetY + Math.round((2000 / 3000) * 368)
    expect(px(receipt, receipt.offsetX + 10, y)).not.toEqual([255, 255, 255])
  })

  it('marks box each finding in its severity colour with a numbered tag', () => {
    const img = withRulers(blank(400, 200), { pageWidth: 400, pageHeight: 200 })
    markIssues(img, [{ n: 3, box: [100, 100, 80, 40], severity: 'error' }])
    // the box's bottom edge
    expect(px(img, img.offsetX + 140, img.offsetY + 139)).toEqual([...SEVERITY_COLORS.error])
  })
})
