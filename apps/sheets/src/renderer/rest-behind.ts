// SPDX-License-Identifier: Apache-2.0
/**
 * Background tabs rest (docs/spec/shell.md, Tabs): Univer's engines draw in a frame loop that
 * never stops, so a workbook behind another tab would keep drawing (and its rxjs timers and
 * observers with it). Behind, each engine's frame tasks are taken off its loop; in front
 * again the same tasks run, and the grid draws what changed meanwhile.
 */
import type { FrontSignal } from '@gladoffice/platform/front'
import { IRenderManagerService } from '@univerjs/engine-render'
import type { UniverRuntime } from './univer-state'

/** The part of Univer's `Engine` the loop uses; `_renderFrameTasks` is its task list. */
export interface LoopEngine {
  _renderFrameTasks?: Array<() => void>
  stopRenderLoop(task?: () => void): void
  runRenderLoop(task: () => void): void
}

/** The tab's front signal, set by `mountEditor` for this frame's one workbook. */
export const frontHost: { signal?: FrontSignal | undefined } = {}

function pause(engines: Iterable<LoopEngine>): () => void {
  const held = [...new Set(engines)].map((engine) => {
    const tasks = [...(engine._renderFrameTasks ?? [])]
    for (const task of tasks) engine.stopRenderLoop(task)
    return { engine, tasks }
  })
  return () => {
    for (const { engine, tasks } of held) for (const task of tasks) engine.runRenderLoop(task)
  }
}

/**
 * Rests the engines while the tab is behind. `onCreated` reports a new render unit, which
 * then rests too. Returns the disposer, which leaves every loop running.
 */
export function restWhileBehind(
  engines: () => Iterable<LoopEngine>,
  onCreated: (listener: () => void) => () => void,
  signal: FrontSignal | undefined = frontHost.signal,
): () => void {
  let resume: (() => void) | undefined
  const apply = (front: boolean) => {
    if (front) {
      resume?.()
      resume = undefined
    } else {
      resume?.()
      resume = pause(engines())
    }
  }
  if (signal?.front === false) apply(false)
  const unwatch = signal?.watch(apply)
  const stopCreated = onCreated(() => {
    if (resume) apply(false)
  })
  return () => {
    unwatch?.()
    stopCreated()
    apply(true)
  }
}

/** `restWhileBehind` on the workbook's render units; a new unit's loop starts a task later. */
export function installRestBehind(runtime: UniverRuntime): () => void {
  const service = runtime.univer.__getInjector().get(IRenderManagerService)
  return restWhileBehind(
    // `_renderFrameTasks` is private in Univer's types: read through the loop's own shape
    () =>
      [...service.getRenderAll().values()].map((render) => render.engine as unknown as LoopEngine),
    (listener) => {
      const created = service.createRender$.subscribe(() => setTimeout(listener))
      return () => created.unsubscribe()
    },
  )
}
