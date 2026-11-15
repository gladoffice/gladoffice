// SPDX-License-Identifier: Apache-2.0
// The design ops write an element's own mask and blend (docs/spec/motion/masks-blend.md, 10.4).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement } from '../types'
import { createDocument, createShape } from '../utils/factory'
import { applyDesignOps, designGuideTopics } from './design-ops'
import { ANIMATION_NOTES } from './slide-ops'

function doc(): ArtboardDocument {
  const d = createDocument({ width: 800, height: 600 })
  d.pages[0]!.elements.push(createShape({ id: 'box' }), {
    id: 'g',
    type: 'group',
    x: 0,
    y: 0,
    width: 400,
    height: 300,
    rotation: 0,
    opacity: 1,
    children: [createShape({ id: 'in' })],
  } as CanvasElement)
  return d
}

const run = (d: ArtboardDocument, ops: unknown[]) => {
  const out = applyDesignOps(d, ops)
  if ('failure' in out) throw new Error(out.failure.error)
  return out.doc
}
const el = (d: ArtboardDocument, id: string) => d.pages[0]!.elements.find((e) => e.id === id)!

describe('masks and blends in the design ops (masks-blend.md 10.4)', () => {
  it('updateElement sets clipShape and blend, null removes them, a group takes no blend', () => {
    let d = run(doc(), [
      {
        op: 'updateElement',
        id: 'box',
        set: { clipShape: { ellipse: [40, 30, 50, 50] }, blend: 'screen' },
      },
      { op: 'updateElement', id: 'g', set: { clipShape: { inset: [0, 0, 0, 50], round: 24 } } },
    ])
    expect(el(d, 'box')).toMatchObject({
      clipShape: { ellipse: [40, 30, 50, 50] },
      blend: 'screen',
    })
    expect(el(d, 'g').clipShape).toEqual({ inset: [0, 0, 0, 50], round: 24 })
    d = run(d, [{ op: 'updateElement', id: 'box', set: { clipShape: null, blend: null } }])
    expect('clipShape' in el(d, 'box')).toBe(false)
    expect('blend' in el(d, 'box')).toBe(false)
    // addElement takes them too
    d = run(d, [
      {
        op: 'addElement',
        page: 0,
        element: { type: 'shape', id: 'leak', blend: 'screen', clipShape: { circle: [50, 0, 0] } },
      },
    ])
    expect(el(d, 'leak')).toMatchObject({ blend: 'screen', clipShape: { circle: [50, 0, 0] } })
    // rejected with the reason: a group's blend, a malformed shape, an unknown mode
    const bad = [
      { op: 'updateElement', id: 'g', set: { blend: 'multiply' } },
      { op: 'updateElement', id: 'box', set: { clipShape: { circle: [10, 50] } } },
      {
        op: 'updateElement',
        id: 'box',
        set: { clipShape: { circle: [10, 50, 50], inset: [0, 0, 0, 0] } },
      },
      { op: 'updateElement', id: 'box', set: { clipShape: { polygon: [0, 0, 100, 0, 50] } } },
      { op: 'updateElement', id: 'box', set: { blend: 'normal' } },
    ]
    for (const op of bad) {
      const out = applyDesignOps(doc(), [op])
      expect('failure' in out, JSON.stringify(op)).toBe(true)
    }
    const group = applyDesignOps(doc(), [bad[0]])
    expect('failure' in group && group.failure.error).toMatch(/group.*blend/)
    // the guide names the fields and the keyframe clips
    const elements = designGuideTopics().find((t) => t.name === 'elements')!
    expect(elements.text()).toMatch(/clipShape/)
    expect(elements.text()).toMatch(/blend/)
    expect(ANIMATION_NOTES.join('\n')).toMatch(/ellipse.*polygon/)
  })
})
