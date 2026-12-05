// SPDX-License-Identifier: Apache-2.0
// A path's box is measured once per path data: a paint-only edit (a colour drag) changes the
// layer but not its outline (docs/spec/svg-editor.md, Several layers selected).
import { describe, expect, it, vi } from 'vitest'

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
const { getNodeWorldBBox } = await import('./geometry')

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
})
