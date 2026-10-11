// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { keepActiveSheet } from '../src/renderer/sheet-focus'

afterEach(() => vi.useRealTimers())

function fixture() {
  const summary = { getSheetId: () => 'summary' }
  const data = { getSheetId: () => 'data' }
  let active = summary
  const workbook = {
    getActiveSheet: () => active,
    setActiveSheet: (sheet: unknown) => {
      active = sheet as typeof summary
    },
  }
  const target = { ...data, getWorkbook: () => workbook }
  return { summary, data, workbook, target }
}

describe('background sheet restoration', () => {
  it('restores an unintended delayed activation by background loading', async () => {
    vi.useFakeTimers()
    const { summary, data, workbook, target } = fixture()
    keepActiveSheet(target, () => {
      queueMicrotask(() => workbook.setActiveSheet(data))
    })
    await vi.runAllTimersAsync()
    expect(workbook.getActiveSheet()).toBe(summary)
  })
})
