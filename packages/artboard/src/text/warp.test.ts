// SPDX-License-Identifier: Apache-2.0
// WordArt text warp (docs/spec/editors.md, WordArt).
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { createDocument, createText } from '../utils/factory'
import { pageToSvg } from '../export/svg'
import { parseOab, serializeDoc } from '../export/oab'
import { warpDrawn, warpLength, warpPath } from './warp'

const box = (preset: string) => ({
  warp: { preset },
  width: 400,
  height: 200,
  fontSize: 40,
})

describe('WordArt warp', () => {
  it('arches, circles and waves draw along their path', () => {
    expect(warpDrawn('textArchUp')).toBe(true)
    expect(warpDrawn('textInflate')).toBe(false)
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

  it('a warp keeps in oab, and a bad one goes', () => {
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages[0]!.elements.push(
      createText({ warp: { preset: 'textWave1', adj: { adj1: 12500 } } }),
      createText({ warp: { preset: '<script>' } }),
    )
    const [a, b] = parseOab(serializeDoc(doc)).pages[0]!.elements
    expect(a).toMatchObject({ warp: { preset: 'textWave1', adj: { adj1: 12500 } } })
    expect(b).not.toHaveProperty('warp')
  })
})
