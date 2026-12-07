// SPDX-License-Identifier: Apache-2.0
/**
 * Draws on change only (docs/spec/shell.md, Background tabs rest): a Univer engine asks for a
 * frame every frame while a render task is registered, although its only tasks,
 * `scene.render()`, draw nothing unless a layer is dirty. An engine whose scenes are all
 * clean stops asking; `Layer.makeDirty(true)`, where every change to a scene ends (objects,
 * viewports and scenes call it), starts the loop again. Written against Univer 0.25's
 * `Engine` (`_renderFunction`, `_renderingQueueLaunched`, `_renderFrameTasks`).
 */
import { Engine, Layer } from '@univerjs/engine-render'

interface FrameLoop {
  _renderFunction: (time: number) => void
  _renderingQueueLaunched: boolean
  _renderFrameTasks: Array<() => void>
}

const gated = new WeakSet<Engine>()

const dirty = (engine: Engine) => Object.values(engine.getScenes()).some((scene) => scene.isDirty())

/** Installs the gate on every engine started from now on; a second call does nothing. */
export function drawOnChange(): void {
  if (gated.has(Engine.prototype)) return
  gated.add(Engine.prototype)
  const start = Engine.prototype.startRenderLoop
  Engine.prototype.startRenderLoop = function (this: Engine) {
    if (!gated.has(this)) {
      gated.add(this)
      const loop = this as unknown as FrameLoop
      const frame = loop._renderFunction
      loop._renderFunction = (time) => {
        if (dirty(this)) frame(time)
        else loop._renderingQueueLaunched = false
      }
    }
    start.call(this)
  }
  const makeDirty = Layer.prototype.makeDirty
  Layer.prototype.makeDirty = function (this: Layer, state = true) {
    const result = makeDirty.call(this, state)
    const engine = state ? this.scene.getEngine() : null
    if (engine && (engine as unknown as FrameLoop)._renderFrameTasks.length > 0)
      engine.startRenderLoop()
    return result
  }
}
