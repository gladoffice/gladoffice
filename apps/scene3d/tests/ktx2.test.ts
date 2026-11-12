// SPDX-License-Identifier: Apache-2.0
// KTX2 textures need a renderer (docs/spec/scene3d.md, Saving and opening › Decoders): the
// editor opens a file that has them with a renderer made for it, and adds models with its
// view's renderer.
import { describe, expect, it, vi } from 'vitest'
import { FakeDoc, FakeView } from './fake-doc'

const seen = vi.hoisted(() => ({
  opened: [] as { name: string; renderer: unknown }[],
  made: 0,
  disposed: 0,
}))
vi.mock('@gladoffice/scene3d-core/view', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  transcoder: () => {
    seen.made++
    return { renderer: { transcoder: true }, dispose: () => seen.disposed++ }
  },
}))
vi.mock('@gladoffice/scene3d-core/doc', async (importOriginal) => {
  const real = await importOriginal<typeof import('@gladoffice/scene3d-core/doc')>()
  return {
    ...real,
    SceneDoc: {
      ...real.SceneDoc,
      create: () => real.SceneDoc.create(),
      open: async (_bytes: Uint8Array, name: string, options: { renderer?: unknown } = {}) => {
        seen.opened.push({ name, renderer: options.renderer })
        return real.SceneDoc.create()
      },
    },
  }
})

const { openDoc } = await import('../src/core')
const { SceneController } = await import('../src/controller.svelte')

const gltf = (extensions: string[]) =>
  new TextEncoder().encode(
    JSON.stringify({
      asset: { version: '2.0' },
      extensionsUsed: extensions,
      extensionsRequired: extensions,
    }),
  )

describe('KTX2 in the editor', () => {
  it('a file with KTX2 textures opens with a renderer made for it, then let go', async () => {
    await openDoc(gltf(['KHR_texture_basisu']), 'packed.gltf')
    await openDoc(gltf([]), 'plain.gltf')
    await openDoc(new TextEncoder().encode('v 0 0 0\n'), 'mesh.obj')
    expect(seen.opened).toEqual([
      { name: 'packed.gltf', renderer: { transcoder: true } },
      { name: 'plain.gltf', renderer: undefined },
      { name: 'mesh.obj', renderer: undefined },
    ])
    expect([seen.made, seen.disposed]).toEqual([1, 1])
  })

  it("a model added to the scene is read with the view's renderer", async () => {
    const doc = new FakeDoc()
    const addAsset = vi.spyOn(doc, 'addAsset')
    const controller = new SceneController(doc)
    const renderer = { view: true } as never
    const view = Object.assign(new FakeView({ onTransform: () => {} }), { renderer })
    controller.attachView(view)
    await controller.addModels([{ name: 'chair.glb', bytes: new Uint8Array([1]) }])
    expect(addAsset).toHaveBeenCalledWith(expect.any(Uint8Array), 'chair.glb', { renderer })
    controller.dispose()
  })
})
