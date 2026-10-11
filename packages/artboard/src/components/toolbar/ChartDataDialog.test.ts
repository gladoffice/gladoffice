// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Edit data (docs/spec/editors.md, Charts).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { expect, it } from 'vitest'
import { createChart } from '../../chart/data'
import ChartDataDialog from './ChartDataDialog.svelte'

it('"Color single values" stays on while the data is edited', async () => {
  render(ChartDataDialog, { open: true, onClose: () => {}, el: createChart({ type: 'column' }) })
  flushSync()
  const toggle = document.querySelector<HTMLButtonElement>(
    '[role="switch"][aria-label="Color single values"]',
  )!
  await fireEvent.click(toggle)
  expect(toggle.getAttribute('aria-checked')).toBe('true')
  const value = document.querySelector<HTMLInputElement>('[data-value="0:0"]')!
  value.value = '42'
  await fireEvent.change(value)
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-add-category]')!)
  await fireEvent.click(
    document.querySelector<HTMLButtonElement>('th button[aria-label="Delete"]')!,
  )
  flushSync()
  expect(toggle.getAttribute('aria-checked')).toBe('true')
})
