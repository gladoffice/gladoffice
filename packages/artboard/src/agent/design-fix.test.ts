// SPDX-License-Identifier: Apache-2.0
// The ops that fix a design critic's finding (docs/spec/agent-editors.md, Design critic, Fix ops).
import { describe, expect, it } from 'vitest'
import type { CanvasElement, GroupElement } from '../types'
import { createDocument, createGroup, createImage, createShape, createText } from '../utils/factory'
import { estimateLayouter, type CriticCheck } from './critic'
import { applyFix, critiqueWithFixes } from './design-fix'

function deck(elements: CanvasElement[]) {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages[0]!.background = '#ffffff'
  doc.pages[0]!.elements = elements
  return doc
}
const text = (partial: Parameters<typeof createText>[0]) =>
  createText({ fontSize: 40, color: '#111111', ...partial })
const check = (doc: ReturnType<typeof deck>) =>
  critiqueWithFixes(doc, { layouter: estimateLayouter })

/** the finding's fix run: the page has no such finding any more */
function fixed(elements: CanvasElement[], of: CriticCheck) {
  const doc = deck(elements)
  const issue = check(doc).find((i) => i.check === of)
  expect(issue, of).toBeDefined()
  expect(issue!.ops, `${of}: ${issue!.fix}`).toBeDefined()
  const next = applyFix(doc, issue!.page, issue!.ops!)!
  expect(check(next).filter((i) => i.check === of)).toEqual([])
  return next.pages[0]!.elements
}

describe('fix ops of the design critic', () => {
  it('a finding with a mechanical fix carries ops that remove it', () => {
    const long = 'A sentence that is far too long for this small fixed box'
    const [grown] = fixed(
      [text({ id: 'a', text: long, x: 100, y: 100, width: 300, height: 50, autoHeight: false })],
      'overflow',
    )
    expect(grown!.height).toBeGreaterThan(50)

    const [moved] = fixed(
      [text({ id: 'a', text: 'Results', x: 1850, y: 100, width: 300 })],
      'off-page',
    )
    expect(moved!.x).toBeLessThan(1850)

    const [dark] = fixed(
      [text({ id: 'a', text: 'Pale words', x: 100, y: 100, width: 600, color: '#dddddd' })],
      'contrast',
    )
    expect((dark as { color?: string }).color).not.toBe('#dddddd')

    const [large] = fixed(
      [text({ id: 'a', text: 'Small print', x: 100, y: 100, width: 600, fontSize: 12 })],
      'small-text',
    )
    expect((large as { fontSize?: number }).fontSize).toBe(24)

    const apart = fixed(
      [
        text({ id: 'a', text: 'First heading', x: 100, y: 100, width: 600 }),
        text({ id: 'b', text: 'Second line', x: 100, y: 110, width: 600 }),
      ],
      'overlap',
    )
    expect(Math.abs(apart[1]!.y - apart[0]!.y)).toBeGreaterThan(40)

    const order = fixed(
      [
        text({ id: 'a', text: 'Under a card', x: 100, y: 100, width: 600 }),
        createShape({ id: 'card', x: 80, y: 80, width: 700, height: 200, fill: '#eef2ff' }),
      ],
      'overlap',
    )
    expect(order.map((el) => el.id)).toEqual(['card', 'a'])

    const cards = [0, 1, 2].map((i) =>
      createShape({
        id: `c${i}`,
        x: i === 1 ? 103 : 100,
        y: 100 + i * 240,
        width: 500,
        height: 200,
      }),
    )
    expect(fixed(cards, 'misaligned').map((el) => el.x)).toEqual([100, 100, 100])
  })

  it('a fix that would bring another finding, or change a locked element, is not offered', () => {
    const long = text({
      id: 'a',
      text: 'A sentence that is far too long for this small fixed box',
      x: 100,
      y: 100,
      width: 300,
      height: 50,
      autoHeight: false,
    })
    expect(check(deck([{ ...long, locked: true }]))[0]).not.toHaveProperty('ops')
    // moved down it would leave the page, moved up it would run into the title above
    const crowd = [
      text({ id: 't', text: 'Title', x: 100, y: 900, width: 600 }),
      text({ id: 'a', text: 'First', x: 100, y: 955, width: 600 }),
      text({ id: 'b', text: 'Second', x: 100, y: 1010, width: 600 }),
      text({ id: 'c', text: 'Third', x: 100, y: 1020, width: 600 }),
    ]
    const issue = check(deck(crowd)).find((i) => i.check === 'overlap' && i.ids.includes('c'))
    expect(issue).toBeDefined()
    expect(issue).not.toHaveProperty('ops')
  })

  it('a copy of a text goes only when it is the same in everything', () => {
    const [a, b] = [100, 108].map((x) => text({ id: `t${x}`, text: 'Results', x, y: 100 }))
    const twice = (copy: CanvasElement) =>
      check(deck([a!, copy])).find((i) => i.message.startsWith('the same text twice'))
    expect(twice(b!)!.ops).toEqual([{ op: 'removeElement', id: 't108' }])
    const linked = { ...b!, link: { type: 'url', url: 'https://example.com' } } as CanvasElement
    expect(twice(linked)).toBeDefined()
    expect(twice(linked)).not.toHaveProperty('ops')
  })

  it('a fix that only trades one overlap for others is not offered', () => {
    const labels = [
      text({ id: 'r', text: 'Results', x: 1850, y: 100, width: 300 }),
      text({ id: 't', text: 'Totals', x: 1680, y: 100, width: 300 }),
      text({ id: 's', text: 'Sales', x: 1680, y: 110, width: 300 }),
    ]
    const issue = check(deck(labels)).find((i) => i.check === 'off-page' && i.ids[0] === 'r')
    expect(issue).toBeDefined()
    expect(issue).not.toHaveProperty('ops')
  })

  it('inside a locked group or one that clips, nothing is moved', () => {
    const inside = (more: Partial<GroupElement>) =>
      check(
        deck([
          createGroup({
            x: 1600,
            y: 100,
            width: 600,
            height: 100,
            children: [text({ id: 'a', text: 'Results', x: 250, y: 0, width: 300 })],
            ...more,
          }),
        ]),
      ).find((i) => i.check === 'off-page')
    expect(inside({})!.ops).toBeDefined()
    expect(inside({ locked: true })).toBeDefined()
    expect(inside({ locked: true })).not.toHaveProperty('ops')
    // the group draws its left 400 px
    const clipShape = { inset: [0, 30, 0, 0] } as GroupElement['clipShape']
    expect(inside({ clipShape })).toBeDefined()
    expect(inside({ clipShape })).not.toHaveProperty('ops')
  })

  it('the measured ground does not vouch for a picture that moves under a text', () => {
    // 2:1, squeezed into a square: at its own shape it reaches the text
    const src = `data:image/png;base64,${btoa('\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\x03\x20\0\0\x01\x90\b\x02\0\0\0')}`
    const doc = deck([
      createImage({
        id: 'p',
        src,
        x: 100,
        y: 100,
        width: 400,
        height: 400,
        stretch: { l: 0, t: 0, r: 0, b: 0 },
      }),
      text({ id: 'a', text: 'On white', x: 600, y: 200, width: 280 }),
    ])
    const white = { lo: 1, hi: 1, std: 0 }
    const issue = critiqueWithFixes(doc, {
      layouter: estimateLayouter,
      ground: () => white as never,
    }).find((i) => i.check === 'stretched')
    expect(issue).toBeDefined()
    expect(issue).not.toHaveProperty('ops')
  })

  it('the check leaves the document writable', () => {
    const doc = deck([
      text({ id: 'a', text: 'Results', x: 1850, width: 300 }),
      text({ id: 'b', text: 'Fine', x: 100, y: 500, width: 300 }),
    ])
    check(doc)
    expect(Object.isFrozen(doc.pages[0]!.elements[1])).toBe(false)
  })

  it('the tries stay out of the result', () => {
    for (const issue of check(deck([text({ id: 'a', text: 'Results', x: 1850, width: 300 })])))
      expect(issue).not.toHaveProperty('tries')
  })
})
