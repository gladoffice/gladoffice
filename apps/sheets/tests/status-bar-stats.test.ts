// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { FUNCTION_NAMES_MATH, FUNCTION_NAMES_STATISTICAL } from '@univerjs/engine-formula'
import { StatusBarService } from '@univerjs/sheets-ui'
import { describe, expect, it } from 'vitest'

import {
  DEFAULT_STATUS_BAR_FUNCS,
  installStatusBarStatsFilter,
  readStatusBarFuncs,
  STATUS_BAR_STATS_STORAGE_KEY,
  toggleStatusBarFunc,
  writeStatusBarFuncs,
} from '../src/renderer/status-bar-stats'
import type { UniverRuntime } from '../src/renderer/univer-state'

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  }
}

describe('status bar statistics preference', () => {
  it('defaults to Excel ticks (Average, Count, Sum) without a stored value', () => {
    expect(readStatusBarFuncs(memoryStorage())).toEqual(['AVERAGE', 'COUNTA', 'SUM'])
    expect(readStatusBarFuncs(null)).toEqual([...DEFAULT_STATUS_BAR_FUNCS])
  })

  it('ignores corrupt or unknown stored entries', () => {
    expect(readStatusBarFuncs(memoryStorage({ [STATUS_BAR_STATS_STORAGE_KEY]: '{' }))).toEqual([
      ...DEFAULT_STATUS_BAR_FUNCS,
    ])
    expect(
      readStatusBarFuncs(
        memoryStorage({ [STATUS_BAR_STATS_STORAGE_KEY]: '["SUM","MEDIAN","MIN"]' }),
      ),
    ).toEqual(['MIN', 'SUM'])
    expect(readStatusBarFuncs(memoryStorage({ [STATUS_BAR_STATS_STORAGE_KEY]: '[]' }))).toEqual([])
  })

  it('toggles a function on and off, keeping canonical order', () => {
    const on = toggleStatusBarFunc(['AVERAGE', 'SUM'], 'MIN')
    expect(on).toEqual(['AVERAGE', 'MIN', 'SUM'])
    expect(toggleStatusBarFunc(on, 'AVERAGE')).toEqual(['MIN', 'SUM'])
    expect(toggleStatusBarFunc(['SUM'], 'SUM')).toEqual([])
  })

  it('round-trips through storage', () => {
    const storage = memoryStorage()
    writeStatusBarFuncs(storage, ['COUNT', 'MAX'])
    expect(readStatusBarFuncs(storage)).toEqual(['COUNT', 'MAX'])
  })

  // Univer shows Sum, Average, Min and Max only when it is told the two counts
  it('three numbers show the ticked statistics, whichever they are', () => {
    const service = new StatusBarService()
    let ticked = [...DEFAULT_STATUS_BAR_FUNCS]
    const filter = installStatusBarStatsFilter(
      { univer: { __getInjector: () => ({ get: () => service }) } } as unknown as UniverRuntime,
      () => ticked,
    )
    const shown = () => service.getState()?.values.map(({ func, value }) => [func, value])
    service.setState({
      values: [
        { func: FUNCTION_NAMES_MATH.SUM, value: 6 },
        { func: FUNCTION_NAMES_STATISTICAL.MAX, value: 3 },
        { func: FUNCTION_NAMES_STATISTICAL.MIN, value: 1 },
        { func: FUNCTION_NAMES_STATISTICAL.COUNTA, value: 3 },
        { func: FUNCTION_NAMES_STATISTICAL.COUNT, value: 3 },
        { func: FUNCTION_NAMES_STATISTICAL.AVERAGE, value: 2 },
      ],
      pattern: '0.00',
    })
    expect(shown()).toEqual([
      ['SUM', 6],
      ['COUNTA', 3],
      ['AVERAGE', 2],
    ])
    expect(service.getState()?.pattern).toBe('0.00')
    ticked = ['MIN']
    filter.refresh()
    expect(shown()).toEqual([['MIN', 1]])
    ticked = []
    filter.refresh()
    expect(shown()).toEqual([])
    service.setState(null)
    expect(shown()).toEqual([])
  })
})
