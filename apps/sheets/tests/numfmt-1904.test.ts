// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { CellValueType } from '@univerjs/core'
import { FontCache } from '@univerjs/engine-render'
import { SheetInterceptorService } from '@univerjs/sheets'
import { afterAll, describe, expect, it, vi } from 'vitest'

import { isCalendarDatePattern } from '@gladoffice/sheets-core/number-format'

import { formatForMeasure, installNumberFormatFix } from '../src/renderer/numfmt-fix'

describe('isCalendarDatePattern', () => {
  it('matches calendar date and datetime patterns', () => {
    expect(isCalendarDatePattern('m/d/yyyy')).toBe(true)
    expect(isCalendarDatePattern('yyyy-mm-dd h:mm')).toBe(true)
    expect(isCalendarDatePattern('d-mmm-yy')).toBe(true)
  })

  it('rejects time-only and elapsed patterns whose magnitude must not shift', () => {
    expect(isCalendarDatePattern('[h]:mm')).toBe(false)
    expect(isCalendarDatePattern('[mm]:ss')).toBe(false)
    expect(isCalendarDatePattern('h:mm:ss')).toBe(false)
    expect(isCalendarDatePattern('[h]:mm:ss;@')).toBe(false)
  })

  it('rejects plain number and text patterns', () => {
    expect(isCalendarDatePattern('#,##0.00')).toBe(false)
    expect(isCalendarDatePattern('@')).toBe(false)
    expect(isCalendarDatePattern('General')).toBe(false)
  })
})

// Exercise the same executors that the live grid uses.
import {
  functionDate,
  NumberValueObject,
  type BaseValueObject,
  type BaseFunction,
  type FUNCTION_NAMES_DATE,
} from '@univerjs/engine-formula'
import { installDateFunctions } from '../src/renderer/formula-functions'
import type { UniverRuntime } from '../src/renderer/univer-state'
const executors = new Map<string, BaseFunction>(
  (functionDate as [new (name: FUNCTION_NAMES_DATE) => BaseFunction, FUNCTION_NAMES_DATE][]).map(
    ([Function, name]) => [name, new Function(name)],
  ),
)
let date1904 = false
const service = {
  getExecutor: (name: string) => executors.get(name),
  registerExecutors: (...values: BaseFunction[]) => {
    for (const value of values) executors.set(String(value.name), value)
  },
}
const installed = installDateFunctions(
  { univer: { __getInjector: () => ({ get: () => service }) } } as unknown as UniverRuntime,
  () => date1904,
)
afterAll(() => installed.dispose())
const calculate = (name: string, ...args: number[]): number | string | boolean =>
  (
    executors
      .get(name)!
      .calculate(...args.map((value) => NumberValueObject.create(value))) as BaseValueObject
  ).getValue()

it('live date formulas use the workbook epoch', () => {
  date1904 = true
  const serial = calculate('DATE', 2026, 11, 3) as number
  expect(serial).toBe(44867)
  expect(calculate('YEAR', serial)).toBe(2026)
  expect(calculate('MONTH', serial)).toBe(11)
  expect(calculate('DAY', serial)).toBe(3)
  expect(calculate('YEAR', 0)).toBe(1904)
  expect(calculate('DAY', 59)).toBe(29)
})

it('YEARFRAC truncates times and uses actual/actual', () => {
  date1904 = false
  expect(calculate('YEARFRAC', 46053, 46329 + 14.75 / 24, 1)).toBeCloseTo(276 / 365, 12)
  // A short interval after leap day uses 365, even though 2024 is a leap year.
  expect(calculate('YEARFRAC', 45505, 45689, 1)).toBeCloseTo(184 / 365, 12)
  expect(calculate('YEARFRAC', 45689, 45505, 1)).toBeCloseTo(184 / 365, 12)
})

it('1904 formula durations display negatives and rounded zero', () => {
  for (const [value, expected] of [
    [-1 / 24, '-1:00'],
    [-5 / 96, '-1:15'],
    [-5.551115123125783e-17, '0:00'],
    [5.551115123125783e-17, '0:00'],
    [0, '0:00'],
  ] as const)
    expect(formatForMeasure('[h]:mm;-[h]:mm', value, true)).toBe(expected)
})

it('1904 formula results pass through the display interceptor', () => {
  const handlers: { priority?: number; handler: (...args: never[]) => unknown }[] = []
  const interceptors = {
    intercept: (_point: unknown, options: (typeof handlers)[number]) => {
      handlers.push(options)
      return { dispose() {} }
    },
  }
  const cf = { composeStyle: () => undefined }
  const runtime = {
    univer: {
      __getInjector: () => ({
        get: (token: unknown) => (token === SheetInterceptorService ? interceptors : cf),
      }),
    },
  } as unknown as UniverRuntime
  const installed = installNumberFormatFix(runtime, () => true)
  const measure = vi.spyOn(FontCache, 'getMeasureText').mockReturnValue({ width: 8 } as never)
  const handler = handlers.find((h) => h.priority === 9.5)!.handler as (...args: unknown[]) => {
    v: unknown
  }
  try {
    for (const [pattern, raw, expected] of [
      ['yyyy-mm-dd', 44867, '2026-11-03'],
      ['[h]:mm;-[h]:mm', -1 / 24, '-1:00'],
      ['[h]:mm;-[h]:mm', -5 / 96, '-1:15'],
      ['[h]:mm;-[h]:mm', -5.551115123125783e-17, '0:00'],
    ] as const) {
      const result = handler(
        { v: '######', t: CellValueType.NUMBER },
        {
          rawData: { v: raw, f: '=A1' },
          workbook: { getStyles: () => ({ getStyleByCell: () => ({ n: { pattern } }) }) },
          worksheet: { getMergedCell: () => null, getColumnWidth: () => 200 },
        },
        (cell: unknown) => cell,
      )
      expect(result.v).toBe(expected)
    }
  } finally {
    measure.mockRestore()
    installed.dispose()
  }
})

it('early Excel dates in live formulas', () => {
  date1904 = false
  expect([0, 1, 59, 60, 61].map((s) => formatForMeasure('yyyy-mm-dd', s, false))).toEqual([
    '1900-01-00',
    '1900-01-01',
    '1900-02-28',
    '1900-02-29',
    '1900-03-01',
  ])
  expect(calculate('DATE', 1900, 1, 1)).toBe(1)
  expect(calculate('DATE', 1900, 2, 29)).toBe(60)
  expect(calculate('DATE', 1900, 3, 1)).toBe(61)
  expect([0, 1, 59, 60, 61].map((s) => calculate('DAY', s))).toEqual([0, 1, 28, 29, 1])
})
