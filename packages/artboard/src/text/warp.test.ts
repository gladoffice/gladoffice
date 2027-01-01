// SPDX-License-Identifier: Apache-2.0
// WordArt text warp (docs/spec/editors.md, WordArt).
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import ElementNode from '../components/canvas/ElementNode.svelte'
import { createDocument, createText } from '../utils/factory'
import { pageToSvg } from '../export/svg'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { warpDrawn, warpGlyphs, warpLength, warpPath, WARP_GALLERY } from './warp'

const box = (preset: string) => ({
  warp: { preset },
  width: 400,
  height: 200,
  fontSize: 40,
})

describe('WordArt warp', () => {
  it('arches, circles and waves draw along their path', () => {
    expect(warpDrawn('textArchUp')).toBe(true)
    expect(warpDrawn('textInflate')).toBe(true)
    expect(warpDrawn('textButton')).toBe(true)
    expect(warpDrawn('textButtonPour')).toBe(true)
    // an arch up: the upper half of an ellipse one ascent inside the box
    expect(warpPath(box('textArchUp'))).toBe('M 32 100 A 168 68 0 0 1 368 100')
    expect(warpPath(box('textArchDown'))).toMatch(/^M 8 100 A 192 92 0 0 0 392 100$/)
    expect(warpPath(box('textCircle'))!.split('A')).toHaveLength(3)
    expect(warpPath(box('textWave1'))!.split('L')).toHaveLength(49)
    expect(warpPath(box('textInflate'))).toBeNull()
    // half an ellipse's perimeter, and a full one for the circle
    expect(warpLength(box('textArchUp'))).toBeCloseTo(387.5, 0)
    expect(warpLength(box('textCircle'))).toBeCloseTo(775.1, 0)
  })

  it('envelope warps stretch each glyph between the preset’s lines', () => {
    const el = createText({
      text: 'AAAAA',
      width: 400,
      height: 200,
      fontSize: 40,
      autoHeight: false,
      warp: { preset: 'textInflate' },
    })
    const same = () => 20
    const glyphs = warpGlyphs(el, same)!
    expect(glyphs.map((g) => g.char).join('')).toBe('AAAAA')
    // the line fills the box's width
    expect(glyphs[0]!.matrix[4]).toBe(0)
    expect(glyphs[4]!.matrix[4] + glyphs[4]!.matrix[0] * 20).toBeCloseTo(400)
    // inflate: the middle glyph is the tallest, the ends alike and upright
    const heights = glyphs.map((g) => g.matrix[3])
    expect(heights[2]).toBeGreaterThan(heights[0]!)
    expect(heights[0]).toBeCloseTo(heights[4]!)
    expect(glyphs[0]!.matrix[1]).toBeCloseTo(0)
    // a slant leans every glyph the same way
    const slant = warpGlyphs({ ...el, warp: { preset: 'textSlantUp' } }, same)!
    expect(slant.every((g) => g.matrix[1] < 0)).toBe(true)
    // two paragraphs share the band, the first above the second
    const two = warpGlyphs({ ...el, text: 'AB\nCD', paragraphs: undefined }, same)!
    expect(two.map((g) => g.char).join('')).toBe('ABCD')
    expect(two[2]!.matrix[5]).toBeGreaterThan(two[0]!.matrix[5])
    // a path warp has no envelope
    expect(warpGlyphs({ ...el, warp: { preset: 'textArchUp' } })).toBeNull()
  })

  it('Hebrew in an envelope reads from the right, its numbers from the left', () => {
    // ten glyphs of 40 px; a space draws nothing and leaves its place empty
    const drawn = (text: string) => {
      const at = Array.from({ length: 10 }, () => '_')
      const el = { ...createText({ text }), ...box('textInflate') }
      for (const g of warpGlyphs(el, () => 20)!) at[Math.round(g.matrix[4] / 40)] = g.char
      return at.join('')
    }
    expect(drawn('אבגד הו 12')).toBe('12_וה_דגבא')
    expect(drawn('ab אבגד cd')).toBe('ab_דגבא_cd')
    expect(drawn('عام ١٢٣ سن')).toBe('نس_١٢٣_ماع')
    expect(drawn('١٢٣ عام سن')).toBe('نس_ماع_١٢٣')
  })

  it('the button sets its paragraphs on its three lines', () => {
    const el = createText({
      text: 'AAA\nBBB\nCCC',
      paragraphs: undefined,
      width: 400,
      height: 200,
      fontSize: 20,
      autoHeight: false,
      warp: { preset: 'textButton' },
    })
    const glyphs = warpGlyphs(el, () => 20)!
    expect(glyphs.map((g) => g.char).join('')).toBe('AAABBBCCC')
    const [a, b, c] = [glyphs.slice(0, 3), glyphs.slice(3, 6), glyphs.slice(6)]
    // the top arc: rising on the left, level at the top, falling on the right; one size
    expect(a[0]!.matrix[1]).toBeLessThan(0)
    expect(a[1]!.matrix[1]).toBeCloseTo(0)
    expect(a[2]!.matrix[1]).toBeGreaterThan(0)
    expect(Math.hypot(a[0]!.matrix[2], a[0]!.matrix[3])).toBeCloseTo(1)
    // the middle glyph hangs from the top: its baseline one ascent below the box's top
    expect(a[1]!.matrix[5]).toBeCloseTo(16, 0)
    // the middle line: level, across the middle
    expect(b.every((g) => g.matrix[1] === 0 && g.matrix[2] === 0)).toBe(true)
    expect(b[0]!.matrix[5]).toBeGreaterThan(90)
    expect(b[0]!.matrix[5]).toBeLessThan(110)
    // the bottom arc: upright at the bottom, standing on it
    expect(c[1]!.matrix[1]).toBeCloseTo(0)
    expect(c[1]!.matrix[3]).toBeCloseTo(1)
    expect(c[1]!.matrix[5]).toBeCloseTo(196, 0)
    expect(c[0]!.matrix[1]).toBeGreaterThan(0)
    // one paragraph takes the top arc only
    const one = warpGlyphs({ ...el, text: 'AAA' }, () => 20)!
    expect(one.every((g) => g.matrix[5] < 100)).toBe(true)
  })

  it("the poured button keeps each band's text inside the band", () => {
    const el = createText({
      text: 'AAA\nBBB\nCCC',
      paragraphs: undefined,
      width: 400,
      height: 200,
      fontSize: 20,
      autoHeight: false,
      warp: { preset: 'textButtonPour' },
    })
    const glyphs = warpGlyphs(el, () => 20)!
    expect(glyphs.map((g) => g.char).join('')).toBe('AAABBBCCC')
    // the middle band is narrower than the box: its text starts and ends inside
    const b = glyphs.slice(3, 6)
    expect(b[0]!.matrix[4]).toBeGreaterThan(10)
    expect(b[2]!.matrix[4] + b[2]!.matrix[0] * 20).toBeLessThan(390)
    // the bands go top to bottom
    expect(glyphs[1]!.matrix[5]).toBeLessThan(b[1]!.matrix[5])
    expect(b[1]!.matrix[5]).toBeLessThan(glyphs[7]!.matrix[5])
  })

  it('WordArt draws lowercase and capitalize as other text does, along a path and in an envelope', () => {
    const host = document.body.appendChild(document.createElement('div'))
    const drawn = (preset: string, textTransform: 'lowercase' | 'capitalize') => {
      const paragraphs = [{ runs: [{ text: "don't SH" }, { text: 'out loud', color: '#ff0000' }] }]
      const el = createText({ ...box(preset), text: "don't SHout loud", paragraphs, textTransform })
      const app = mount(ElementNode, { target: host, props: { el } })
      flushSync()
      const text = [...host.querySelectorAll('svg text')].map((t) => t.textContent!)
      void unmount(app)
      // an envelope draws no glyph for a space
      return text.join('').replace(/\s/g, '')
    }
    for (const preset of ['textArchUp', 'textInflate']) {
      expect(drawn(preset, 'capitalize')).toBe("Don'tSHoutLoud")
      expect(drawn(preset, 'lowercase')).toBe("don'tshoutloud")
    }
    host.remove()
  })

  it('an envelope warp exports its glyphs, each with its own transform', () => {
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages[0]!.elements.push(
      createText({ text: 'Wide', autoHeight: false, height: 200, warp: { preset: 'textChevron' } }),
    )
    const svg = new DOMParser().parseFromString(pageToSvg(doc, 0), 'image/svg+xml')
    const texts = [...svg.querySelectorAll('text[transform^="matrix("]')]
    expect(texts.map((t) => t.textContent).join('')).toBe('Wide')
  })

  it('the warp gallery offers PowerPoint’s Transform presets', () => {
    expect(WARP_GALLERY.map((g) => g.presets.length)).toEqual([4, 36])
  })

  it('a warped box draws its text on a textPath in the SVG export', () => {
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages[0]!.elements.push(
      createText({
        text: 'Arched',
        autoHeight: false,
        height: 200,
        warp: { preset: 'textArchUp' },
      }),
    )
    const svg = new DOMParser().parseFromString(pageToSvg(doc, 0), 'image/svg+xml')
    const path = svg.querySelector('textPath')!
    expect(path.textContent).toBe('Arched')
    expect(svg.querySelector(path.getAttribute('href')!)).not.toBeNull()
  })

  it('a warp keeps in gladoffice, and a bad one goes', () => {
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages[0]!.elements.push(
      createText({ warp: { preset: 'textWave1', adj: { adj1: 12500 } } }),
      createText({ warp: { preset: '<script>' } }),
    )
    const [a, b] = parseGladOfficeFile(serializeDoc(doc)).pages[0]!.elements
    expect(a).toMatchObject({ warp: { preset: 'textWave1', adj: { adj1: 12500 } } })
    expect(b).not.toHaveProperty('warp')
  })
})
