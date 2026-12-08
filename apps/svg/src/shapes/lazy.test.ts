// SPDX-License-Identifier: Apache-2.0
// The shape gallery stays out of the editor's first open (docs/spec/svg-editor.md, Basic shapes).
import { join } from 'node:path'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountApp, stubCanvasLayout } from '../hooks/test/app-testing'
import { SRC, staticGraph } from '../hooks/test/static-graph'
import { shapeKit } from './lazy.svelte'

beforeEach(stubCanvasLayout)
afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

describe('lazy shape gallery', () => {
  it("the gallery loads on the flyout's first open, not with the editor", async () => {
    // no static import of the editor reaches the gallery module or the Design editor's data
    const graph = staticGraph(join(SRC, 'mount.ts'))
    expect(graph.has('components/Toolbar/ShapesTool.svelte')).toBe(true)
    expect(graph.has('shapes/lazy.svelte.ts')).toBe(true)
    expect(graph.has('shapes/shape-path.ts')).toBe(false)
    const gallery = [...graph.packages].filter((spec) =>
      spec.startsWith('@gladoffice/artboard/data'),
    )
    expect(gallery).toEqual([])

    const app = mountApp()
    expect(shapeKit.current).toBeNull()
    app.view.getByRole('button', { name: 'Basic shapes' }).click()
    flushSync()
    // the first imports of the kit and of the gallery component are cold, and either may
    // arrive first
    await vi.waitFor(
      () => {
        flushSync()
        expect(document.querySelector('.shapes-flyout')?.textContent).not.toMatch(/could not/)
        expect(shapeKit.current).not.toBeNull()
        expect(document.querySelector('.shapes-flyout [data-shape="star-5"]')).not.toBeNull()
      },
      { timeout: 20_000 },
    )
  }, 30_000)

  it('the agent loads the gallery only for a batch or a guide that needs it', () => {
    // svg_read and an apply without shapes never fetch the catalogue
    const graph = staticGraph(join(SRC, 'agent/surface.ts'))
    expect(graph.has('agent/svg-ops-apply.ts')).toBe(true)
    expect(graph.has('shapes/shape-path.ts')).toBe(false)
    const gallery = [...graph.packages].filter((spec) =>
      spec.startsWith('@gladoffice/artboard/data'),
    )
    expect(gallery).toEqual([])
  })
})
