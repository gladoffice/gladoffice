// SPDX-License-Identifier: Apache-2.0
// An agent's PDF waits for conditional formats computed by the formula engine
// (docs/spec/conversions.md, Formula results are settled). Univer's view model is a stand-in
// with its calculate units' status.
import { describe, expect, it, vi } from 'vitest'
import { BehaviorSubject } from 'rxjs'
import {
  ConditionalFormattingRuleModel,
  ConditionalFormattingViewModel,
} from '@univerjs/preset-sheets-conditional-formatting'
import { settleConditionalFormats } from '../src/renderer/cf-settle'
import type { UniverRuntime } from '../src/renderer/univer-state'

function runtime(statuses: Record<string, BehaviorSubject<string>>, plugin = true) {
  const read = vi.fn()
  const units = new Map(
    Object.entries(statuses).map(([cfId, status]) => [cfId, { preComputingStatus$: status }]),
  )
  const services = new Map<unknown, unknown>([
    [
      ConditionalFormattingRuleModel,
      {
        getSubunitRules: () =>
          Object.keys(statuses).map((cfId) => ({
            cfId,
            ranges: [{ startRow: 1, startColumn: 5, endRow: 9, endColumn: 5 }],
          })),
      },
    ],
    [
      ConditionalFormattingViewModel,
      {
        getCellCfs: read,
        _calculateUnitManagers: new Map([['book', new Map([['sheet', units]])]]),
      },
    ],
  ])
  const injector = {
    has: (token: unknown) => plugin && services.has(token),
    get: (token: unknown) => services.get(token),
  }
  return {
    read,
    runtime: { univer: { __getInjector: () => injector } } as unknown as UniverRuntime,
  }
}

describe('conditional formats before an agent PDF', () => {
  it('an agent PDF waits for a conditional format the formula engine is computing', async () => {
    const computing = new BehaviorSubject('preComputing')
    const done = new BehaviorSubject('preComputingEnd')
    const { runtime: r, read } = runtime({ a: computing, b: done })
    let settled = false
    const wait = settleConditionalFormats(r, 'book', 'sheet').then(() => (settled = true))
    // each rule's first cell is read, which starts its computing
    expect(read).toHaveBeenCalledWith('book', 'sheet', 1, 5)
    expect(read).toHaveBeenCalledTimes(2)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(settled).toBe(false)
    // the result arrived: Univer resets the unit for its next read
    computing.next('preComputingStart')
    await wait
    expect(settled).toBe(true)
  })

  it('a sheet with no conditional formats, or no plugin, is ready at once', async () => {
    await settleConditionalFormats(runtime({}).runtime, 'book', 'sheet')
    const { runtime: r, read } = runtime({ a: new BehaviorSubject('preComputing') }, false)
    await settleConditionalFormats(r, 'book', 'sheet')
    expect(read).not.toHaveBeenCalled()
  })

  it('a conditional format that never finishes computing holds the PDF 5 seconds at most', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      const { runtime: r } = runtime({ a: new BehaviorSubject('preComputing') })
      let settled = false
      const wait = settleConditionalFormats(r, 'book', 'sheet').then(() => (settled = true))
      await vi.advanceTimersByTimeAsync(4_900)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(200)
      await wait
      expect(settled).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
})
