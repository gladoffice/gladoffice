// SPDX-License-Identifier: Apache-2.0
// The arrange ops of the design catalog (docs/spec/agent-editors.md, Design ops).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement } from '../types'
import { createDocument, createShape } from '../utils/factory'
import { MAX_GROUP_DEPTH } from '../utils/group-depth'
import { applyDesignOps } from './design-ops'

const doc = (): ArtboardDocument => {
  const d = createDocument({ width: 400, height: 300 })
  d.pages[0]!.elements = ['a', 'b', 'c'].map((id) => ({ ...createShape({}), id }))
  return d
}

describe('groupElements', () => {
  it('groupElements takes an optional id that later ops of the batch target', () => {
    const out = applyDesignOps(doc(), [
      { op: 'groupElements', ids: ['a', 'b'], id: 'cam' },
      { op: 'updateElement', id: 'cam', set: { x: 20 } },
    ])
    expect(out).not.toHaveProperty('failure')
    const { doc: d, records } = out as { doc: ArtboardDocument; records: { created?: string }[] }
    expect(records[0]!.created).toBe('cam')
    expect(d.pages[0]!.elements.find((e) => e.id === 'cam')).toMatchObject({ type: 'group', x: 20 })
    // an id in use is refused; none gives a new one
    const taken = applyDesignOps(doc(), [{ op: 'groupElements', ids: ['a', 'b'], id: 'c' }])
    expect(taken).toMatchObject({ failure: { error: 'element id "c" is already used' } })
    const plain = applyDesignOps(doc(), [{ op: 'groupElements', ids: ['a', 'b'] }])
    expect((plain as { records: { created: string }[] }).records[0]!.created).toMatch(/\w{6,}/)
  })
})

describe('arrange honeycomb', () => {
  it('a refused honeycomb names the rule an element as deep as groups nest breaks', () => {
    const d = doc()
    let deep: CanvasElement = { ...createShape({}), id: 'leaf' }
    for (let i = 0; i < MAX_GROUP_DEPTH; i++)
      deep = { ...deep, id: `g${i}`, type: 'group', children: [deep] } as CanvasElement
    d.pages[0]!.elements = [deep, { ...createShape({ x: 200 }), id: 'free' }]
    const out = applyDesignOps(d, [{ op: 'arrange', ids: [deep.id, 'free'], layout: 'honeycomb' }])
    expect((out as { failure: { error: string } }).failure.error).toMatch(
      /no element already nested as deep as groups go/,
    )
  })
})
