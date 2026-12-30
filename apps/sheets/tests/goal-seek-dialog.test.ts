// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import GoalSeekDialog from '../src/chrome/dialogs/GoalSeekDialog.svelte'
import { solveGoalSeek } from '../src/renderer/goal-seek'
import { formatNumber, parseNumber } from '../src/renderer/i18n/numbers'
import { click, mountChromePart } from './chrome-harness'
import { parityWorkbook } from './parity-workbook'

it('reads back Arabic formatted numbers including negative values and grouping', () => {
  for (const number of [1.5, -1.5, 12345.75, -12345.75]) {
    expect(parseNumber(formatNumber(number, 'ar'), 'ar')).toBe(number)
  }
})

it('Goal Seek reads locally grouped integers before plain decimals', () => {
  for (const lang of ['de', 'nl'] as const) {
    expect(parseNumber(formatNumber(1234, lang), lang)).toBe(1234)
    expect(parseNumber('1.5', lang)).toBe(1.5)
  }
})

it('Goal Seek accepts a formatted Arabic target and saves the solved cells', () =>
  solve('ar', formatNumber(1.5, 'ar', { useGrouping: false })))

it('Goal Seek solves full-width targets', async () => {
  await solve('ja', '１．５')
  await solve('zh', '１．５')
})

async function solve(lang: 'ar' | 'ja' | 'zh', target: string) {
  const book = parityWorkbook({ 0: { 0: { v: 2 }, 1: { f: '=A1*3' } } }, true)
  const mounted = mountChromePart(
    GoalSeekDialog,
    {},
    {
      lang,
      actions: {
        activeCell: () => 'B1',
        goalSeek: (setCell, toValue, byCell) =>
          solveGoalSeek(book.runtime, { setCell, toValue, byCell }),
      },
    },
  )
  try {
    await vi.waitFor(() => expect(book.sheet.getRange('B1').getValue()).toBe(6))
    const fields = mounted.target.querySelectorAll('input')
    fields[1]!.value = target
    fields[1]!.dispatchEvent(new Event('input', { bubbles: true }))
    fields[2]!.value = 'A1'
    fields[2]!.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    click(mounted.target.querySelector('.gladoffice-dialog-primary')!)
    await vi.waitFor(() => expect(book.sheet.getRange('B1').getValue()).toBeCloseTo(1.5))
    await vi.waitFor(() => {
      expect(
        mounted.target.querySelector('.gladoffice-dialog-primary')!.hasAttribute('disabled'),
      ).toBe(false)
      expect(mounted.target.querySelector('[role="alert"]')).toBeNull()
    })
    expect(mounted.target.textContent).toContain(formatNumber(0.5, lang, { useGrouping: false }))
    const saved = await book.save()
    expect(saved.cells.A1?.value).toBeCloseTo(0.5)
    expect(saved.cells.B1?.formula).toBe('=A1*3')
  } finally {
    mounted.destroy()
    book.dispose()
  }
}
