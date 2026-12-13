// SPDX-License-Identifier: Apache-2.0
// An agent's PDF waits for conditional formats computed by the formula engine
// (docs/spec/conversions.md, Conditional formats are settled too). Univer's view model is a
// stand-in whose calculate units behave as Univer's BaseCalculateUnit does: a read without the
// formula's result enters `preComputing`, a read with it ends there, and a reset (a result
// arriving, or a rule change) goes back to `preComputingStart`.
import { describe, expect, it, vi } from 'vitest'
import { BehaviorSubject } from 'rxjs'
import {
  ConditionalFormattingRuleModel,
  ConditionalFormattingViewModel,
} from '@univerjs/preset-sheets-conditional-formatting'
import { settleConditionalFormats } from '../src/renderer/cf-settle'
import type { UniverRuntime } from '../src/renderer/univer-state'

class Unit {
  readonly preComputingStatus$ = new BehaviorSubject('preComputingStart')
  constructor(public resultReady: boolean) {}
  read() {
    this.preComputingStatus$.next(this.resultReady ? 'preComputingEnd' : 'preComputing')
  }
  reset() {
    this.preComputingStatus$.next('preComputingStart')
  }
}

function runtime(units: Record<string, Unit>, plugin = true) {
  const reads = vi.fn()
  const services = new Map<unknown, unknown>([
    [
      ConditionalFormattingRuleModel,
      {
        getSubunitRules: () =>
          Object.keys(units).map((cfId) => ({
            cfId,
            ranges: [{ startRow: 1, startColumn: 5, endRow: 9, endColumn: 5 }],
          })),
      },
    ],
    [
      ConditionalFormattingViewModel,
      {
        getCellCfs: (...cell: unknown[]) => {
          reads(...cell)
          for (const unit of Object.values(units)) unit.read()
        },
        _calculateUnitManagers: new Map([
          ['book', new Map([['sheet', new Map(Object.entries(units))]])],
        ]),
      },
    ],
  ])
  const injector = {
    has: (token: unknown) => plugin && services.has(token),
    get: (token: unknown) => services.get(token),
  }
  return {
    reads,
    runtime: { univer: { __getInjector: () => injector } } as unknown as UniverRuntime,
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 10))

describe('conditional formats before an agent PDF', () => {
  it('an agent PDF waits for a conditional format the formula engine is computing', async () => {
    const computing = new Unit(false)
    const { runtime: r, reads } = runtime({ a: computing, b: new Unit(true) })
    let settled = false
    const wait = settleConditionalFormats(r, 'book', 'sheet').then(() => (settled = true))
    // after Univer's 100 ms batch of invalidations the rules' first cell is read, which
    // starts the computing
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(reads).toHaveBeenCalledWith('book', 'sheet', 1, 5)
    expect(settled).toBe(false)
    // a reset without the result (a rule change) is read again and still waits
    computing.reset()
    await tick()
    expect(computing.preComputingStatus$.value).toBe('preComputing')
    expect(settled).toBe(false)
    // the result arrives: Univer resets the unit, and the next read has it
    computing.resultReady = true
    computing.reset()
    await wait
    expect(computing.preComputingStatus$.value).toBe('preComputingEnd')
  })

  it("an agent PDF waits for the invalidations of the recalculation's results", async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearInterval', 'Date'] })
    try {
      // computed before the recalculation: ready at once, were it read now
      const unit = new Unit(true)
      const { runtime: r } = runtime({ a: unit })
      let settled = false
      const wait = settleConditionalFormats(r, 'book', 'sheet').then(() => (settled = true))
      // Univer applies the batch of the new values' invalidations: the engine computes again
      await vi.advanceTimersByTimeAsync(90)
      unit.resultReady = false
      unit.reset()
      await vi.advanceTimersByTimeAsync(500)
      expect(unit.preComputingStatus$.value).toBe('preComputing')
      expect(settled).toBe(false)
      unit.resultReady = true
      unit.reset()
      await wait
      expect(unit.preComputingStatus$.value).toBe('preComputingEnd')
    } finally {
      vi.useRealTimers()
    }
  })

  it('a sheet with no conditional formats, or no plugin, is ready at once', async () => {
    await settleConditionalFormats(runtime({}).runtime, 'book', 'sheet')
    const { runtime: r, reads } = runtime({ a: new Unit(false) }, false)
    await settleConditionalFormats(r, 'book', 'sheet')
    expect(reads).not.toHaveBeenCalled()
  })

  it('a conditional format that never finishes computing holds the PDF 5 seconds at most', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearInterval', 'Date'] })
    try {
      const unit = new Unit(false)
      const { runtime: r } = runtime({ a: unit })
      let settled = false
      const wait = settleConditionalFormats(r, 'book', 'sheet').then(() => (settled = true))
      // a reset meanwhile does not restart the 5 seconds
      await vi.advanceTimersByTimeAsync(3_000)
      unit.reset()
      await vi.advanceTimersByTimeAsync(1_900)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(200)
      await wait
      expect(settled).toBe(true)
      // nothing still listens to the unit's status
      expect(unit.preComputingStatus$.observed).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})
