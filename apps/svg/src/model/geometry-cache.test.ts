// SPDX-License-Identifier: Apache-2.0
// A path's box is measured once per path data: a paint-only edit (a colour drag) changes the
// layer but not its outline (docs/spec/svg-editor.md, Several layers selected). The kept
// outlines are bounded, least recently used first out, and a drag's are not kept.
import { afterEach, describe, expect, it, vi } from 'vitest'

const parses = vi.hoisted(() => ({ count: 0 }))
vi.mock('../engine/path', async (importOriginal) => {
  const original = await importOriginal<typeof import('../engine/path')>()
  return {
    ...original,
    pathDataToCubicPaths: (...args: Parameters<typeof original.pathDataToCubicPaths>) => {
      parses.count += 1
      return original.pathDataToCubicPaths(...args)
    },
  }
})

const { makeProject } = await import('../bones/testing')
const { createPath } = await import('./factories')
const { getNodeWorldBBox, outlineCache } = await import('./geometry')

const budget = outlineCache.budget
afterEach(() => {
  outlineCache.budget = budget
  outlineCache.live = false
  outlineCache.clear()
})

/** The box of a project of one path with this data. */
function measure(d: string) {
  return getNodeWorldBBox(makeProject({ bones: [], nodes: [createPath({ id: 'p', d })] }), 'p')
}

describe('measuring paths', () => {
  it('a paint-only edit does not measure a path again', () => {
    const d = 'M0 0 L10 0 L10 7 C 12 9 3 4 0 0 Z'
    const path = createPath({ id: 'p', d })
    let project = makeProject({ bones: [], nodes: [path] })
    const box = getNodeWorldBBox(project, 'p')
    const after = parses.count
    // the colour drag: a new layer object, the same outline
    project = { ...project, nodes: { p: { ...path, fill: { kind: 'solid', color: '#ff0000' } } } }
    expect(getNodeWorldBBox(project, 'p')).toEqual(box)
    expect(parses.count).toBe(after)
    // a new outline is measured
    project = { ...project, nodes: { p: { ...path, d: 'M0 0 L20 0 L20 5 Z' } } }
    expect(getNodeWorldBBox(project, 'p').width).toBe(20)
    expect(parses.count).toBe(after + 1)
  })

  it('the kept outlines stay within their budget, least recently used first out', () => {
    outlineCache.budget = 40
    const outline = (i: number) => `M${i} 0 L${i + 1} 0 L${i + 1} 1 L${i} 1 Z`
    for (let i = 0; i < 50; i += 1) measure(outline(i))
    expect(outlineCache.segments).toBeLessThanOrEqual(40)
    expect(outlineCache.entries.size).toBeLessThan(50)
    // the newest is kept, the oldest gone
    const before = parses.count
    measure(outline(49))
    expect(parses.count).toBe(before)
    measure(outline(0))
    expect(parses.count).toBe(before + 1)
  })

  it('4,097 paths measured twice in turn are measured once', () => {
    const outlines = Array.from({ length: 4097 }, (_, i) => `M${i} 0 L${i + 3} 0 L${i} 4 Z`)
    outlines.forEach(measure)
    const before = parses.count
    outlines.forEach(measure)
    expect(parses.count).toBe(before)
  })

  it("a drag's outlines are measured, not kept; a new document empties the cache", () => {
    outlineCache.live = true
    for (let i = 0; i < 20; i += 1) measure(`M0 0 L${i + 1} 0 L0 3 Z`)
    expect(outlineCache.entries.size).toBe(0)
    outlineCache.live = false
    measure('M0 0 L20 0 L0 3 Z')
    expect(outlineCache.entries.size).toBe(1)
    outlineCache.clear()
    expect([outlineCache.entries.size, outlineCache.segments]).toEqual([0, 0])
  })
})
