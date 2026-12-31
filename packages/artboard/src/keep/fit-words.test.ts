// SPDX-License-Identifier: Apache-2.0
// Writing content into a template (docs/spec/ai.md, Writing it out): a word that fits on a
// line of its own never breaks inside, and a team of three keeps no fourth sample portrait.
import { describe, expect, it } from 'vitest'
import type { CanvasElement, Page, TextElement } from '../types'
import { createImage, createShape, createText } from '../utils/factory'
import { keepContent } from './apply'
import { estimateMeasurer, wordsFit, type LineMeasurer } from './fit'

/** every character is half its font size wide; words never break */
const measurer: LineMeasurer = {
  width: (runs) =>
    Math.max(
      ...runs.map((r) => r.text.length * Number(/([\d.]+)px/.exec(r.font)![1]) * 0.5).concat(0),
    ),
  lines(runs, maxWidth) {
    let lines = 1
    let x = 0
    for (const r of runs) {
      const size = Number(/([\d.]+)px/.exec(r.font)![1])
      for (const word of r.text.split(/(?<= )/)) {
        const w = word.length * size * 0.5
        if (x + w > maxWidth + 0.01 && x > 0) {
          lines++
          x = 0
        }
        x += w
      }
    }
    return lines
  },
}

const SIZE = { width: 1920, height: 1080 }
const page = (elements: CanvasElement[]): Page => ({
  id: `p${Math.random().toString(36).slice(2, 8)}`,
  background: '#ffffff',
  role: 'team',
  elements,
})
const texts = (p: Page) => p.elements.filter((e): e is TextElement => e.type === 'text')

describe('writing content into a template', () => {
  it('a large figure in a wide font shrinks to one line where only an estimate measures', () => {
    const stat = createText({ role: 'stat', text: '3', x: 110, y: 45, width: 700, height: 690 })
    Object.assign(stat, { fontSize: 540, lineHeight: 1, fontFamily: 'Syncopate' })
    const doc = { ...SIZE, pages: [page([createText({ role: 'stat', text: '90' })])] }
    const opts = { measurer: estimateMeasurer }
    const out = texts(keepContent(doc, { ...SIZE, pages: [page([stat])] }, opts).pages[0]!)[0]!
    expect(out.text).toBe('90')
    // bold Syncopate draws "90" 1.77 em wide
    expect(1.77 * 540 * (out.fontScale ?? 1)).toBeLessThanOrEqual(700)
    expect(wordsFit(out, estimateMeasurer)).toBe(true)
  })

  it('write_content shrinks a title before a word breaks inside', () => {
    const title = createText({ role: 'title', text: 'Sample', x: 120, y: 200, width: 450 })
    Object.assign(title, { fontSize: 160, lineHeight: 1 })
    const tpl = { ...SIZE, pages: [{ ...page([title]), role: undefined }] }
    // "Loamly" is 480 px at 160 px: a line of its own at 0.925
    const doc = {
      ...SIZE,
      pages: [{ ...page([createText({ role: 'title', text: 'Loamly' })]), role: undefined }],
    }
    const out = texts(keepContent(doc, tpl, { measurer }).pages[0]!)[0]!
    expect(out.text).toBe('Loamly')
    expect(out.autofit).toBe('shrink')
    expect(out.fontScale).toBe(0.925)
    expect(wordsFit(out, measurer)).toBe(true)
    expect(out.height).toBe(148)
  })

  it('write_content lets a compound break at its hyphen', () => {
    const box = (text: string) =>
      Object.assign(createText({ text, x: 0, y: 0, width: 450 }), { fontSize: 160 })
    // each part is at most 400 px at 160 px, the whole over 640
    expect(wordsFit(box('Loam-Rise'), measurer)).toBe(true)
    expect(wordsFit(box('Loam/Rise'), measurer)).toBe(true)
    expect(wordsFit(box('Loamrise'), measurer)).toBe(false)
    // a browser does not break between digits
    expect(wordsFit(box('1999-2024'), measurer)).toBe(false)
  })

  it('write_content keeps no sample portrait beyond the people given', () => {
    const member = (i: number) => [
      createShape({ x: 100 + 440 * i, y: 250, width: 420, height: 480 }),
      createShape({ x: 150 + 440 * i, y: 300, width: 300, height: 300 }),
      createImage({
        id: `pic${i}`,
        role: 'picture',
        src: `asset:sample-${i}.webp`,
        x: 120 + 440 * i,
        y: 270,
        width: 320,
        height: 320,
      }),
      createText({
        id: `name${i}`,
        role: 'name',
        text: `Sample ${i}`,
        x: 120 + 440 * i,
        y: 650,
        width: 380,
      }),
    ]
    // behind the fourth: a ground, and a panel too large for a card; both stay
    const ground = createShape({ x: 1400, y: 200, width: 500, height: 600 })
    ground.deco = 'ground'
    const panel = createShape({ x: 1380, y: 100, width: 540, height: 900 })
    const tpl = { ...SIZE, pages: [page([ground, panel, ...[0, 1, 2, 3].flatMap(member)])] }
    const people = ['Inês Marques', 'Tomás Rey', 'Lea Brun'].map((name, i) =>
      createText({ role: 'name', text: name, x: 100 + 500 * i, y: 600 }),
    )
    const out = keepContent({ ...SIZE, pages: [page(people)] }, tpl, { measurer }).pages[0]!
    expect(texts(out).map((t) => t.text)).toEqual(['Inês Marques', 'Tomás Rey', 'Lea Brun'])
    const pictures = out.elements.flatMap((e) => (e.type === 'image' ? [e.src] : []))
    expect(pictures).toEqual([0, 1, 2].map((i) => `asset:sample-${i}.webp`))
    // a card is 420 px wide, a frame 300
    expect(out.elements.flatMap((e) => (e.type === 'shape' ? [e.width] : []))).toEqual([
      500, 540, 420, 300, 420, 300, 420, 300,
    ])
  })
})
