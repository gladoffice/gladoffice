// SPDX-License-Identifier: MIT
// A template's pages hold only the fields the reader keeps (docs/spec/editors/design.md, The
// .glad file, Strict fields): the template validator names a field the reader would refuse.
import { describe, expect, it } from 'vitest'
import type { Template } from '@gladoffice/artboard/types'
import { strayFieldCheck } from '../tools/stray-fields-check'

const FILTERS = { brightness: 100, contrast: 100, saturate: 100, blur: 0, grayscale: 0, sepia: 0 }
const box = { x: 0, y: 0, width: 100, height: 100, rotation: 0, opacity: 1 }

const picture = {
  id: 'pic',
  type: 'image',
  ...box,
  src: 'asset:a.webp',
  filters: FILTERS,
  naturalAspect: 1,
  flipH: false,
  flipV: false,
  borderColor: '#ffffff',
  borderWidth: 6,
}
const shape = { id: 'ground', type: 'shape', ...box, shapeId: 'rect', fill: '#222222' }
const stage = (extra: Record<string, unknown> = {}) => ({
  id: 'stage',
  type: 'group',
  ...box,
  children: [shape, picture],
  ...extra,
})
const template = (elements: unknown[]) =>
  ({
    id: 'website-x-g1',
    category: 'website',
    pages: [{ id: 'p', name: 'Home', elements }],
  }) as unknown as Template

describe('stray fields in a template', () => {
  it("a group carrying a picture's fields is named with its path", () => {
    const t = template([
      {
        id: 'band',
        type: 'group',
        ...box,
        children: [
          stage({ filters: FILTERS, naturalAspect: 1, flipH: false, borderColor: '#ffffff' }),
        ],
      },
    ])
    expect(strayFieldCheck(t)).toEqual([
      `website-x-g1.json: unknown field pages[0].elements[0].children[0].filters; another tool's data belongs in "extensions"`,
      `website-x-g1.json: unknown field pages[0].elements[0].children[0].naturalAspect; another tool's data belongs in "extensions"`,
      `website-x-g1.json: unknown field pages[0].elements[0].children[0].flipH; another tool's data belongs in "extensions"`,
      `website-x-g1.json: unknown field pages[0].elements[0].children[0].borderColor; another tool's data belongs in "extensions"`,
    ])
  })

  it('a template whose pages the reader keeps whole has no problem', () => {
    // the picture keeps its own fields; the group holds only group fields
    expect(strayFieldCheck(template([stage()]))).toEqual([])
    // the template's own fields are not the pages' (the reader never sees them)
    const t = template([stage()])
    Object.assign(t, { importance: 40, tags: ['a'], created: '2026-11-28T10:00:00Z' })
    expect(strayFieldCheck(t)).toEqual([])
  })

  it('a long list is cut after five paths and counted', () => {
    const t = template([
      stage({
        filters: FILTERS,
        naturalAspect: 1,
        flipH: false,
        flipV: false,
        borderColor: '#fff',
        borderWidth: 6,
        shadow: { x: 0, y: 0, blur: 1, color: '#000' },
      }),
    ])
    const lines = strayFieldCheck(t)
    expect(lines).toHaveLength(6)
    expect(lines[5]).toBe('website-x-g1.json: and 2 more unknown fields')
  })
})
