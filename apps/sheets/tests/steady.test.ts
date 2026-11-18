// SPDX-License-Identifier: Apache-2.0
import { LifecycleService, LifecycleStages } from '@univerjs/core'
import { describe, expect, it, vi } from 'vitest'

import { steadyAfterFirstDraw } from '../src/renderer/steady'

const lifecycleAt = (stage: LifecycleStages) => {
  const lifecycle = new LifecycleService({ debug() {} } as never)
  for (let next = LifecycleStages.Ready; next <= stage; next++) lifecycle.stage = next
  return lifecycle
}

describe('steadyAfterFirstDraw (docs/spec/editors/spreadsheet.md, Ready at the first click)', () => {
  it('the Steady stage follows the first draw at once', async () => {
    const lifecycle = lifecycleAt(LifecycleStages.Ready)
    const steady = vi.fn()
    lifecycle.lifecycle$.subscribe((stage) => {
      if (stage === LifecycleStages.Steady) steady()
    })
    steadyAfterFirstDraw(lifecycle)
    // a workbook without a grid (the ribbon tests' harness) never draws and stays Ready
    await Promise.resolve()
    expect(lifecycle.stage).toBe(LifecycleStages.Ready)
    lifecycle.stage = LifecycleStages.Rendered
    await vi.waitFor(() => expect(lifecycle.stage).toBe(LifecycleStages.Steady))
    // Univer's own 3 s timer sets the same stage later: no error, nothing starts twice
    lifecycle.stage = LifecycleStages.Steady
    expect(steady).toHaveBeenCalledTimes(1)
  })

  it('a grid that has drawn already is Steady at once', () => {
    const lifecycle = lifecycleAt(LifecycleStages.Rendered)
    steadyAfterFirstDraw(lifecycle)
    expect(lifecycle.stage).toBe(LifecycleStages.Steady)
  })
})
