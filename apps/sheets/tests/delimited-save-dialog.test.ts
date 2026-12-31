// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import Dialogs from '../src/chrome/dialogs/Dialogs.svelte'
import { chooseDelimitedSave, DELIMITED_SAVE_NO_WARNING } from '../src/chrome/delimited-save'
import { click, dialogCard, keydown, mountChromePart, type Mounted } from './chrome-harness'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.destroy()
  mounted = undefined
  localStorage.clear()
})

it('the delimited warning traps focus and Escape cancels without remembering', async () => {
  mounted = mountChromePart(Dialogs, {})
  const choice = chooseDelimitedSave(mounted.chrome, 'tsv')
  const card = await dialogCard()
  expect(card.textContent).toContain('TSV keeps only the values of the current sheet')
  const buttons = [...card.querySelectorAll('button')]
  expect(document.activeElement).toBe(buttons.at(-1))
  // a native modal dialog keeps Tab inside (browser E2E covers it)
  expect((card as HTMLDialogElement).open).toBe(true)
  click(card.querySelector('input')!)
  keydown(card, { key: 'Escape' })
  expect(await choice).toBe('cancel')
  expect(localStorage.getItem(DELIMITED_SAVE_NO_WARNING)).toBeNull()
})

it('the delimited warning remembers only choosing the text format', async () => {
  mounted = mountChromePart(Dialogs, {})
  const xlsx = chooseDelimitedSave(mounted.chrome, 'csv')
  let card = await dialogCard()
  click(card.querySelector('input')!)
  click(
    [...card.querySelectorAll('button')].find((button) => button.textContent === 'Save as .xlsx')!,
  )
  expect(await xlsx).toBe('xlsx')
  expect(localStorage.getItem(DELIMITED_SAVE_NO_WARNING)).toBeNull()
  const keep = chooseDelimitedSave(mounted.chrome, 'csv')
  card = await dialogCard()
  click(card.querySelector('input')!)
  click(
    [...card.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Save as CSV',
    )!,
  )
  expect(await keep).toBe('keep')
  expect(localStorage.getItem(DELIMITED_SAVE_NO_WARNING)).toBe('1')
  expect(await chooseDelimitedSave(mounted.chrome, 'tsv')).toBe('keep')
})

it('the question of a CSV save may stay open for as long as the person likes', async () => {
  mounted = mountChromePart(Dialogs, {})
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  onTestFinished(() => void vi.useRealTimers())
  const onProgress = vi.fn()
  const choice = chooseDelimitedSave(mounted.chrome, 'csv', onProgress)
  const card = await dialogCard()
  vi.advanceTimersByTime(300_000)
  // the shell gives up after two minutes without a word (save.ts, armCaptureTimeout)
  expect(onProgress.mock.calls.length).toBeGreaterThan(5)
  keydown(card, { key: 'Escape' })
  expect(await choice).toBe('cancel')
  onProgress.mockClear()
  vi.advanceTimersByTime(300_000)
  expect(onProgress).not.toHaveBeenCalled()
})
