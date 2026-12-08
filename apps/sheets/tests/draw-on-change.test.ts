// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Drawing on change (docs/spec/shell.md, Background tabs rest): a clean Univer engine asks for no frames; a change
// to one of its scenes asks again, and the frame draws it. Real Univer Engine, Scene and Layer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Engine, Layer, Scene } from '@univerjs/engine-render'
import { drawOnChange } from '../src/renderer/draw-on-change'

let frames: FrameRequestCallback[] = []
const runFrames = (count: number) => {
  for (let i = 0; i < count; i++) {
    const due = frames
    frames = []
    for (const frame of due) frame(performance.now())
  }
}

beforeEach(() => {
  frames = []
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame))
  vi.stubGlobal('cancelAnimationFrame', () => {})
  HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: () => () => ({}) })) as never
})
afterEach(() => vi.unstubAllGlobals())

describe('sheets draws on change (docs/spec/shell.md, Background tabs rest)', () => {
  it('an idle Univer engine asks for no frames, and a change draws once', () => {
    drawOnChange()
    drawOnChange()
    const engine = new Engine('book', { elementWidth: 40, elementHeight: 20 })
    const scene = new Scene('grid', engine)
    const layer = new Layer(scene)
    scene.addLayer(layer)
    const render = vi.spyOn(scene, 'render')
    engine.runRenderLoop(() => scene.render())
    runFrames(5)
    // the first frame draws the new layer; then the loop parks
    expect(layer.isDirty()).toBe(false)
    expect(frames).toHaveLength(0)
    const drawn = render.mock.calls.length
    layer.makeDirty(true)
    expect(frames).toHaveLength(1)
    runFrames(5)
    expect(render.mock.calls.length).toBe(drawn + 1)
    expect(layer.isDirty()).toBe(false)
    expect(frames).toHaveLength(0)
  })

  it('a change behind (no render task) asks for no frame and draws on return', () => {
    drawOnChange()
    const engine = new Engine('book2', { elementWidth: 40, elementHeight: 20 })
    const scene = new Scene('grid', engine)
    const layer = new Layer(scene)
    scene.addLayer(layer)
    const task = () => scene.render()
    engine.runRenderLoop(task)
    runFrames(3)
    engine.stopRenderLoop(task)
    layer.makeDirty(true)
    expect(frames).toHaveLength(0)
    engine.runRenderLoop(task)
    runFrames(3)
    expect(layer.isDirty()).toBe(false)
    expect(frames).toHaveLength(0)
  })
})
