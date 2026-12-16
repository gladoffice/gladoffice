// SPDX-License-Identifier: Apache-2.0
// design read reports a laid-out page's boxes as its layout places them, laying out only the
// pages it reports (docs/spec/agent-editors.md, Layout ops).
import { describe, expect, it, vi } from 'vitest'
import type { ArtboardDocument, GroupElement } from '../types'
import { createDocument, createShape } from '../utils/factory'
import { relaidOut } from '../store/relaid-out'
import { applyDesignOps, describeDesign } from './design-ops'

vi.mock('../store/relaid-out', async (original) => {
  const real = await original<typeof import('../store/relaid-out')>()
  return { relaidOut: vi.fn(real.relaidOut) }
})

const section = (id: string, y: number, height: number): GroupElement => ({
  id,
  type: 'group',
  x: 0,
  y,
  width: 1440,
  height,
  rotation: 0,
  opacity: 1,
  role: 'section',
  layout: { width: 'fill', height: 'fixed' },
  children: [
    Object.assign(createShape({ x: 40, y: 40, width: 300, height: 100 }), { id: `${id}-s` }),
  ],
})

/** two column pages whose second section is stored 500 px below where the layout puts it */
function staleSite(): ArtboardDocument {
  const doc = createDocument({ name: 'Stale', width: 1440, height: 1024 })
  doc.kind = 'site'
  const column = {
    direction: 'column' as const,
    gap: 0,
    padding: { t: 0, r: 0, b: 0, l: 0 },
    align: 'start' as const,
    justify: 'start' as const,
  }
  doc.pages = [0, 1].map((i) => ({
    ...doc.pages[0]!,
    id: `p${i}`,
    autoLayout: column,
    elements: [section(`a${i}`, 0, 400), section(`b${i}`, 900, 400)],
  }))
  return doc
}

describe('describeDesign on laid-out pages', () => {
  it('reports the boxes the layout places and leaves the stored document as it was', () => {
    const doc = staleSite()
    const before = structuredClone(doc)
    const page = describeDesign(doc).pages[1]!
    expect(page.elements.map((e) => e.y)).toEqual([0, 400])
    expect(doc).toEqual(before)
  })

  it('reports a page whose auto layout is only in a group as its layout places it', () => {
    const doc = staleSite()
    const page = doc.pages[1]!
    // an ordinary page holding one auto-layout column (setAutoLayout on a group)
    const column = { ...section('col', 0, 900), autoLayout: page.autoLayout! }
    column.children = [section('c1', 0, 400), section('c2', 900, 400)]
    delete page.autoLayout
    page.elements = [column]
    const read = describeDesign(doc, 1).pages[0]
    const find = (v: unknown, id: string): { y: number } | undefined => {
      if (!v || typeof v !== 'object') return undefined
      if ((v as { id?: unknown }).id === id) return v as { y: number }
      for (const child of Object.values(v)) {
        const hit = find(child, id)
        if (hit) return hit
      }
      return undefined
    }
    expect([find(read, 'c1')?.y, find(read, 'c2')?.y]).toEqual([0, 400])
    // and a batch places from those boxes
    vi.mocked(relaidOut).mockClear()
    applyDesignOps(doc, [{ op: 'renameDocument', name: 'Laid out' }])
    expect(vi.mocked(relaidOut).mock.calls.map(([, index]) => index)).toContain(1)
  })

  it('with one page named, lays out that page only', () => {
    vi.mocked(relaidOut).mockClear()
    const read = describeDesign(staleSite(), 1)
    expect(read.pages.map((p) => p.index)).toEqual([1])
    expect(read.pages[0]!.elements.map((e) => e.y)).toEqual([0, 400])
    expect(vi.mocked(relaidOut).mock.calls.map(([, index]) => index)).toEqual([1])
  })
})
