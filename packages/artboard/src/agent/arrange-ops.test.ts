// SPDX-License-Identifier: Apache-2.0
// The arrange ops of the design catalog (docs/spec/agent-editors.md, Design ops).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument } from '../types'
import { createDocument, createShape } from '../utils/factory'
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
