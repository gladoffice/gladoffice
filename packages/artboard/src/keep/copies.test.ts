// SPDX-License-Identifier: Apache-2.0
// Text copies when a template is applied (docs/spec/template-semantics.md, Keeping
// content, Text copies): a shadow or outline of a text follows its original.
import { describe, expect, it } from 'vitest'
import { halfEmMeasurer, textsOf } from '../agent/test-deck'
import type { ElementRole } from '../roles'
import type { CanvasElement, GroupElement, Page } from '../types'
import { createShape, createText } from '../utils/factory'
import { keepContent } from './apply'
import { pageContent } from './content'
import { textCopies } from './copies'

const size = { width: 1080, height: 1350 }
const page = (elements: CanvasElement[]): Page => ({
  id: `p${Math.random().toString(36).slice(2, 8)}`,
  background: '#ffffff',
  elements,
})
const text = (id: string, role: ElementRole | undefined, words: string, extra = {}) =>
  createText({ id, ...(role ? { role } : {}), text: words, ...extra })

/** a poster whose title and subtitle have shadows: the role on the back, the front without one */
function shadowed(): { width: number; height: number; pages: Page[] } {
  return {
    ...size,
    pages: [
      page([
        createShape({ x: 0, y: 0, width: 1080, height: 1350, fill: '#fdf6e3' }),
        text('title-shadow', 'title', 'SAMPLE TITLE', {
          x: 100,
          y: 200,
          width: 800,
          height: 125,
          fontSize: 100,
          fontFamily: 'Back',
          color: '#ff0000',
        }),
        text('title-front', undefined, 'SAMPLE TITLE', {
          x: 96,
          y: 196,
          width: 800,
          height: 125,
          fontSize: 100,
          fontFamily: 'Front',
          color: '#000000',
        }),
        createShape({ id: 'tag', x: 90, y: 590, width: 520, height: 70 }),
        text('sub', 'subtitle', 'Sample subtitle', { x: 100, y: 600, width: 500, height: 50 }),
        text('sub-outline', undefined, 'Sample subtitle', {
          x: 103,
          y: 603,
          width: 500,
          height: 50,
        }),
        text('body', 'body', 'Sample body text', { x: 100, y: 900, width: 800, height: 50 }),
      ]),
    ],
  }
}

/** the user's page: a title with a shadow of its own, and a body */
function mine(
  title: string,
  body = 'Our own body',
): { width: number; height: number; pages: Page[] } {
  return {
    ...size,
    pages: [
      page([
        text('my-title', 'title', title, { x: 60, y: 80, width: 900, height: 120, fontSize: 90 }),
        text('my-shadow', undefined, title, {
          x: 62,
          y: 82,
          width: 900,
          height: 120,
          fontSize: 90,
        }),
        text('my-body', 'body', body, { x: 60, y: 700, width: 900, height: 50 }),
      ]),
    ],
  }
}

/** the template's ids are new after applying it: its title texts by their font */
const front = (p: Page) => textsOf(p).find((t) => t.fontFamily === 'Front')!
const back = (p: Page) => textsOf(p).find((t) => t.fontFamily === 'Back')!

describe('text copies', () => {
  it('a text copy is matched to the original with the same words nearby', () => {
    const p = shadowed().pages[0]!
    const copies = textCopies(p, size)
    expect([...copies].map(([c, o]) => [c.id, o.id])).toEqual([
      ['title-front', 'title-shadow'],
      ['sub-outline', 'sub'],
    ])
    // not a copy: far away, other words, a text with a role of its own
    const far = text('far', undefined, 'Sample body text', { x: 100, y: 1100, width: 800 })
    const other = text('other', undefined, 'Other words', { x: 101, y: 901, width: 800 })
    const roled = text('roled', 'label', 'Sample body text', { x: 102, y: 902, width: 800 })
    const q = page([...p.elements, far, other, roled])
    expect([...textCopies(q, size).keys()].map((c) => c.id)).toEqual(['title-front', 'sub-outline'])
    // page coordinates across groups; the nearest original wins
    const inGroup = text('in-group', 'title', 'Night', { x: 10, y: 10, width: 400, height: 60 })
    const group: GroupElement = {
      id: 'g',
      type: 'group',
      x: 200,
      y: 300,
      width: 420,
      height: 80,
      rotation: 0,
      opacity: 1,
      children: [inGroup],
    }
    const nearer = text('nearer', 'heading', 'Night', { x: 214, y: 314, width: 400, height: 60 })
    const copy = text('copy', undefined, 'Night', { x: 213, y: 313, width: 400, height: 60 })
    const r = page([group, nearer, copy])
    expect(textCopies(r, size).get(copy)?.id).toBe('nearer')
    const s = page([group, copy])
    expect(textCopies(s, size).get(copy)?.id).toBe('in-group')
  })

  it("a copy on the user's page is not content", () => {
    const user = mine('Skin Contact')
    const content = pageContent(user.pages[0]!, size, 0, 1)
    expect(content.items.map((i) => (i.kind === 'text' ? i.text : i.kind))).toEqual([
      'Skin Contact',
      'Our own body',
    ])
    const result = keepContent(user, shadowed(), { measurer: halfEmMeasurer, spill: true })
    expect(result).toMatchObject({ added: 0, moved: 0 })
  })

  it("a copy takes its original's new text and keeps its own style and offset", () => {
    const result = keepContent(mine('Skin Contact'), shadowed(), {
      measurer: halfEmMeasurer,
      spill: true,
    })
    const p = result.pages[0]!
    const [b, f] = [back(p), front(p)]
    expect([b.text, f.text]).toEqual(['Skin Contact', 'Skin Contact'])
    expect([f.color, f.fontSize]).toEqual(['#000000', 100])
    expect([f.x - b.x, f.y - b.y]).toEqual([-4, -4])
    // no sample words are left anywhere on the page
    expect(textsOf(p).some((t) => t.text.includes('SAMPLE'))).toBe(false)
  })

  it('a copy shrinks and grows with its original', () => {
    // two lines at full size: the box grows
    const grown = keepContent(mine('Skin Contact Natural'), shadowed(), {
      measurer: halfEmMeasurer,
    }).pages[0]!
    expect(back(grown).height).toBe(250)
    expect(front(grown).height).toBe(250)
    // more than the room down to the subtitle: the box shrinks
    const long = 'A very long natural wine title that will never fit in the room it has'
    const result = keepContent(mine(long), shadowed(), { measurer: halfEmMeasurer })
    const p = result.pages[0]!
    const [b, f] = [back(p), front(p)]
    expect(b.autofit).toBe('shrink')
    expect(b.fontScale).toBeLessThan(1)
    expect([f.autofit, f.autoHeight, f.fontScale, f.lnSpcReduction, f.height]).toEqual([
      b.autofit,
      b.autoHeight,
      b.fontScale,
      b.lnSpcReduction,
      b.height,
    ])
    expect([f.x - b.x, f.y - b.y]).toEqual([-4, -4])
    expect(result.fit).toEqual(expect.arrayContaining([b.id, f.id]))
  })

  it('a copy goes with its unused original', () => {
    // the user's page has no subtitle: the subtitle, its outline and its tag go
    const result = keepContent(mine('Skin Contact'), shadowed(), {
      measurer: halfEmMeasurer,
      spill: true,
    })
    const p = result.pages[0]!
    expect(textsOf(p).some((t) => t.text === 'Sample subtitle')).toBe(false)
    expect(p.elements.some((e) => e.type === 'shape' && e.width === 520)).toBe(false)
    expect(textsOf(p)).toHaveLength(3)
  })
})
