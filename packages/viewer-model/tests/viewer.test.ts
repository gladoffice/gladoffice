// SPDX-License-Identifier: Apache-2.0
// The viewer reads a model with its view's renderer, so KTX2 textures are transcoded
// (docs/spec/scene3d.md, Saving and opening › Decoders).
import { describe, expect, it, vi } from 'vitest'
import type { EditorContext } from '@gladoffice/platform'

const seen = vi.hoisted(() => ({ renderer: undefined as unknown, reset: 0, disposed: 0 }))
vi.mock('@gladoffice/scene3d-core/view', () => {
  class SceneView {
    readonly renderer = { isWebGLRenderer: true }
    readonly root = { add: vi.fn() }
    resetView() {
      seen.reset++
    }
    dispose() {
      seen.disposed++
    }
  }
  return { SceneView }
})
vi.mock('@gladoffice/scene3d-core/io', async (importOriginal) => {
  const real = await importOriginal<typeof import('@gladoffice/scene3d-core/io')>()
  return {
    ...real,
    loadModel: async (bytes: Uint8Array, name: string, options: { renderer?: unknown } = {}) => {
      seen.renderer = options.renderer
      if (name === 'packed.glb') throw new real.ModelError('decoder', ['KTX2'])
      return real.loadModel(bytes, name)
    },
  }
})

const { openModel } = await import('../src/viewer.svelte')

const context = { lang: 'en' } as EditorContext
const file = (text: string, name: string) => ({
  id: name,
  name,
  bytes: new TextEncoder().encode(text),
  mimeType: '',
  lastModified: 0,
})

describe('the viewer', () => {
  it('reads the model with the view renderer and frames it', async () => {
    await openModel(file('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n', 'tri.obj'), context)
    expect(seen.renderer).toEqual({ isWebGLRenderer: true })
    expect(seen.reset).toBe(1)
  })

  it('names the decoder that could not load, and lets the view go', async () => {
    const before = seen.disposed
    await expect(openModel(file('', 'packed.glb'), context)).rejects.toThrow(
      'The KTX2 decoder could not be loaded.',
    )
    expect(seen.disposed).toBe(before + 1)
  })
})
