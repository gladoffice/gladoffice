// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// The live view of a turned 3D model (docs/spec/scene3d-embed.md, On the canvas) with a
// stand-in for the WebGL renderer.
import { expect, test, vi } from 'vitest'

vi.mock('three', async (importOriginal) => {
  const three = await importOriginal<typeof import('three')>()
  class FakeRenderer {
    domElement = document.createElement('canvas')
    setClearColor() {}
    setPixelRatio() {}
    setSize() {}
    render() {}
    dispose() {}
  }
  return { ...three, WebGLRenderer: FakeRenderer }
})

const { SceneDoc } = await import('../src/doc/index')
const { liveView } = await import('../src/embed/live')

test('a turn started twice keeps the canvas of the later live view', async () => {
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  const doc = SceneDoc.create()
  await doc.apply([{ op: 'add', node: { kind: 'primitive', shape: 'box' } }])
  const glb = await doc.save()
  doc.dispose()
  const host = document.body.appendChild(document.createElement('div'))
  const camera = { azimuth: 30, elevation: 20, distance: 4, fov: 50, target: [0, 0, 0] } as const
  const model = { glb, camera: { ...camera, target: [0, 0, 0] as [number, number, number] } }
  // the first view is made, then a second on the same host before the first goes
  const first = await liveView(host, model, 1)
  const second = await liveView(host, model, 1)
  first.dispose()
  expect(host.querySelectorAll('canvas')).toHaveLength(1)
  second.dispose()
  expect(host.querySelectorAll('canvas')).toHaveLength(0)
  vi.unstubAllGlobals()
})
