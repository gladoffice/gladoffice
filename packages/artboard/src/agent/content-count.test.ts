// SPDX-License-Identifier: Apache-2.0
// Several layouts for one page role (docs/spec/ai.md): the page made for as many entries.
import { expect, it } from 'vitest'
import type { CanvasElement, Page, Template } from '../types'
import { createText } from '../utils/factory'
import { slideRoles, writeContent, type ContentSlide } from './content'
import { hitOf } from './templates'
import { H, halfEmMeasurer, rolesTemplate, textsOf, W } from './test-deck'

/** a content page of `n` cards side by side, each an item group or (`loose`) its texts alone */
function cardsPage(n: number, loose = false): Page {
  const w = Math.floor(1680 / n) - 40
  const cards = Array.from({ length: n }, (_, i): CanvasElement[] => {
    const at = { x: 120 + i * (w + 40), y: 400 }
    const texts = (['heading', 'body'] as const).map((role, k) =>
      createText({
        id: `${n}-${i}-${role}`,
        text: `Sample ${role} ${i + 1}`,
        role,
        x: loose ? at.x : 0,
        y: (loose ? at.y : 0) + k * 80,
        width: w,
        height: k ? 220 : 60,
        fontSize: k ? 28 : 40,
      }),
    )
    if (loose) return texts
    const box = { ...at, width: w, height: 300, rotation: 0, opacity: 1 }
    return [{ id: `${n}-${i}`, type: 'group', role: 'item', ...box, children: texts }]
  }).flat()
  const title = { x: 120, y: 80, width: 1680, height: 100, fontSize: 72 }
  return {
    id: `cards-${n}`,
    background: '#ffffff',
    role: 'content',
    elements: [
      createText({ id: `${n}-title`, text: 'Sample title', role: 'title', ...title }),
      ...cards,
    ],
  }
}

/** pages 1… of four, three and five cards */
function threeLayouts(loose = false): Template {
  const template = rolesTemplate('layouts', 'Layouts', '#ff7a00')
  const [cover, , stats, closing] = template.pages
  const cards = [4, 3, 5].map((n) => cardsPage(n, loose))
  return { ...template, pages: [cover!, ...cards, stats!, closing!] }
}

const slide = (n: number): ContentSlide => ({
  role: 'content',
  title: `${n} things`,
  items: Array.from({ length: n }, (_, i) => ({
    heading: `Thing ${n}.${i + 1}`,
    body: `Why ${n}.${i + 1}`,
  })),
})
const cover: ContentSlide = { role: 'title', title: 'Deck' }
const write = (pages: ContentSlide[], template: Template) =>
  writeContent(pages, slideRoles(pages), { width: W, height: H }, template, halfEmMeasurer)

it.each([false, true])(
  'write_content takes the page made for as many entries (loose texts: %s)',
  (loose) => {
    const pages = [cover, slide(3), slide(4), slide(5)]
    const result = write(pages, threeLayouts(loose))
    expect(result.chosen).toEqual([0, 2, 1, 3])
    expect(result.split).toBe(0)
    expect(result.unplaced).toEqual([])
  },
)

it('the page made for as many entries is taken again and again', () => {
  const pages = [cover, ...Array.from({ length: 8 }, () => slide(3))]
  expect(write(pages, threeLayouts()).chosen).toEqual([0, 2, 2, 2, 2, 2, 2, 2, 2])
})

it('two pages made for as many entries take turns', () => {
  const template = threeLayouts()
  template.pages.splice(3, 0, { ...cardsPage(3), id: 'cards-3b' })
  const pages = [cover, slide(3), slide(3)]
  expect(write(pages, template).chosen).toEqual([0, 2, 3])
})

it('a filled card keeps its step number, and an unused card goes with its number', () => {
  const template = rolesTemplate('steps', 'Steps', '#ff7a00')
  const page = cardsPage(4)
  let n = 0
  for (const el of page.elements)
    if (el.type === 'group')
      el.children.push(
        createText({
          id: `step-${++n}`,
          text: `0${n}`,
          role: 'label',
          x: 0,
          y: -60,
          width: 60,
          height: 40,
          fontSize: 28,
        }),
      )
  template.pages.splice(1, 2, page)
  const result = write([cover, slide(3)], template)
  expect(result.chosen).toEqual([0, 1])
  const texts = textsOf(result.pages[1]!).map((t) => t.text)
  expect(texts.filter((t) => /^\d+$/.test(t)).sort()).toEqual(['01', '02', '03'])
})

it('entries over the largest page are split evenly over the pages made for them', () => {
  const result = write([cover, slide(6), slide(7)], threeLayouts())
  expect(result.chosen).toEqual([0, 2, 2, 1, 2])
  expect(result.unplaced).toEqual([])
  const last = textsOf(result.pages[4]!).map((t) => t.text)
  expect(last).toEqual(expect.arrayContaining(['7 things', 'Thing 7.5', 'Why 7.7']))
})

it('template_search says how many entries each page is made for', () => {
  const template = threeLayouts()
  const hit = hitOf({ ...template, pageCount: template.pages.length }, template)
  expect(hit.pageEntries).toEqual([
    null,
    { items: 4 },
    { items: 3 },
    { items: 5 },
    { stats: 3 },
    null,
  ])
})
