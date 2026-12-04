// SPDX-License-Identifier: Apache-2.0
// Background tabs rest (docs/spec/shell.md, Tabs): behind another tab, every Univer engine
// stops its frame loop; in front again the same loops run once more.
import { describe, expect, it, vi } from 'vitest'
import { createFront } from '@gladoffice/platform/front'
import { Subject } from 'rxjs'
import {
  frontHost,
  installRestBehind,
  restWhileBehind,
  type LoopEngine,
} from '../src/renderer/rest-behind'
import type { UniverRuntime } from '../src/renderer/univer-state'

/** an engine as Univer's: a list of frame tasks a frame loop runs */
function engine(tasks: Array<() => void>): LoopEngine & { running: () => boolean } {
  const own = {
    _renderFrameTasks: [...tasks],
    stopRenderLoop: vi.fn((task?: () => void) => {
      own._renderFrameTasks = task ? own._renderFrameTasks.filter((t) => t !== task) : []
    }),
    runRenderLoop: vi.fn((task: () => void) => {
      if (!own._renderFrameTasks.includes(task)) own._renderFrameTasks.push(task)
    }),
    running: () => own._renderFrameTasks.length > 0,
  }
  return own
}

describe('sheets rest behind (docs/spec/shell.md, Background tabs rest)', () => {
  it("sheets stops every engine's frame loop behind and runs the same loops in front", () => {
    const draw = () => {}
    const cell = () => {}
    const engines = [engine([draw]), engine([cell])]
    let created: (() => void) | undefined
    const front = createFront(true)
    const dispose = restWhileBehind(
      () => engines,
      (listener) => {
        created = listener
        return () => (created = undefined)
      },
      front.signal,
    )
    expect(engines.every((e) => e.running())).toBe(true)
    front.set(false)
    expect(engines.some((e) => e.running())).toBe(false)
    // a render unit made while behind rests too
    const late = engine([() => {}])
    engines.push(late)
    created!()
    expect(late.running()).toBe(false)
    front.set(true)
    expect(engines[0]!._renderFrameTasks).toEqual([draw])
    expect(engines[1]!._renderFrameTasks).toEqual([cell])
    expect(late.running()).toBe(true)
    dispose()
    expect(created).toBeUndefined()
  })

  it('sheets never restarts the loop of a render unit disposed while behind', () => {
    // a file that finishes opening behind Home replaces the placeholder workbook's unit
    const placeholder = engine([() => {}])
    const engines = [placeholder]
    const front = createFront(true)
    restWhileBehind(
      () => engines,
      () => () => {},
      front.signal,
    )
    front.set(false)
    engines.splice(0, 1)
    front.set(true)
    expect(placeholder.running()).toBe(false)
    expect(placeholder.runRenderLoop).not.toHaveBeenCalled()
  })

  it("sheets rests a workbook's grid made behind, as Univer reports it (created$)", () => {
    vi.useFakeTimers()
    try {
      // Univer's workbook renderer calls createRender(), which emits created$ only
      const created = new Subject<unknown>()
      const units = new Map<string, { engine: LoopEngine }>()
      const service = {
        created$: created,
        createRender$: new Subject<unknown>(),
        getRenderAll: () => units,
      }
      const runtime = {
        univer: { __getInjector: () => ({ get: () => service }) },
      } as unknown as UniverRuntime
      const front = createFront(true)
      frontHost.signal = front.signal
      const dispose = installRestBehind(runtime)
      front.set(false)
      const grid = engine([() => {}])
      units.set('book', { engine: grid })
      created.next(units.get('book'))
      vi.runAllTimers()
      expect(grid.running()).toBe(false)
      front.set(true)
      expect(grid.running()).toBe(true)
      dispose()
    } finally {
      frontHost.signal = undefined
      vi.useRealTimers()
    }
  })

  it('a workbook opened behind starts resting', () => {
    const one = engine([() => {}])
    restWhileBehind(
      () => [one],
      () => () => {},
      createFront(false).signal,
    )
    expect(one.running()).toBe(false)
  })
})
