// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Edit data (docs/spec/editors.md, Charts).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { expect, it } from 'vitest'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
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

it('typed data stays when the chart is changed elsewhere while the dialog is open', async () => {
  const el = createChart({ type: 'column' })
  const props = createComponentProps({ open: true, onClose: () => {}, el })
  render(ChartDataDialog, { props })
  flushSync()
  const value = document.querySelector<HTMLInputElement>('[data-value="0:0"]')!
  value.value = '42'
  await fireEvent.change(value)
  // an agent's edit while the user types
  props.el = { ...el, chart: { ...el.chart, legend: 'top' } }
  flushSync()
  expect(document.querySelector<HTMLInputElement>('[data-value="0:0"]')!.value).toBe('42')
})
