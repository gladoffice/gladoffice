// SPDX-License-Identifier: Apache-2.0
// KTX2 on a poster and in a 3D clip (docs/spec/scene3d-embed.md, The element): a KTX2
// picture is transcoded for a renderer, as the live turn's is; read without one it would
// stay a blank texture that WebGL draws black.
import { Group } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { texturedGlb } from './io-node-helpers'

const made = vi.hoisted(() => [] as object[])
vi.mock('three', async (importOriginal) => {
  const real = await importOriginal<typeof import('three')>()
  // Node has no WebGL: a renderer that is only itself
  class WebGLRenderer {
    constructor() {
      made.push(this)
    }
  }
  return { ...real, WebGLRenderer }
})
const calls = vi.hoisted(() => [] as unknown[])
vi.mock('../src/io/load', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/io/load')>()
  return {
    ...real,
    loadModel: async (_bytes: Uint8Array, _name: string, options: { renderer?: unknown } = {}) => {
      calls.push(options.renderer)
      return { object: new Group(), missing: [], animations: [] }
    },
  }
})
vi.mock('../src/render', () => ({
  renderPicture: async () => ({ bytes: new Uint8Array([1]) }),
}))

const { drawPoster } = await import('../src/embed/draw')
const { openModelClip } = await import('../src/embed/clip')

const CAMERA = { azimuth: 0, elevation: 0, distance: 5, fov: 45, target: [0, 0, 0] } as const
const ktx2 = () => texturedGlb(new Uint8Array(32), 'image/ktx2')

describe('KTX2 pictures on posters and clips', () => {
  it('a poster and a clip read a KTX2 model with a renderer, and other models without one', async () => {
    const poster = (glb: Uint8Array) =>
      drawPoster({ glb, camera: { ...CAMERA, target: [0, 0, 0] }, width: 8, height: 8 })
    await poster(ktx2())
    await poster(texturedGlb())
    const stage = () => ({
      canvas: {} as never,
      options: {} as never,
      draw: () => () => {},
      dispose() {},
    })
    const canvas = () => ({ getContext: () => null }) as never
    const clip = (glb: Uint8Array) =>
      openModelClip(
        { glb, camera: { ...CAMERA, target: [0, 0, 0] }, width: 8, height: 8 },
        { stage, canvas },
      )
    ;(await clip(ktx2())).dispose()
    ;(await clip(texturedGlb())).dispose()
    expect(made).toHaveLength(1)
    expect(calls).toEqual([made[0], undefined, made[0], undefined])
  })
})
