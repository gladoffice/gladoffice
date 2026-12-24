// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Edit data (docs/spec/editors.md, Charts).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { expect, it } from 'vitest'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import { REGION_KEY } from '@gladoffice/platform/region'
import { clearToast, lastToast } from '../../../dev/src/toasts'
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

it('a typed value that is no number is said, and the shown one is as the Region writes it', async () => {
  localStorage.setItem(REGION_KEY, 'DE')
  try {
    render(ChartDataDialog, { open: true, onClose: () => {}, el: createChart({ type: 'column' }) })
    flushSync()
    const value = document.querySelector<HTMLInputElement>('[data-value="0:0"]')!
    expect(value.value).toBe('4,3')
    value.value = '1.234,5'
    await fireEvent.change(value)
    expect(value.value).toBe('1234,5')
    value.value = '1.5'
    await fireEvent.change(value)
    expect(value.value).toBe('')
    expect(lastToast()?.text).toBe('Cells left empty, as they hold no number: 1')
  } finally {
    localStorage.removeItem(REGION_KEY)
  }
})

it("a scatter chart's typed x that is no number is said and left empty", async () => {
  localStorage.setItem(REGION_KEY, 'DE')
  try {
    render(ChartDataDialog, { open: true, onClose: () => {}, el: createChart({ type: 'scatter' }) })
    flushSync()
    const x = document.querySelector<HTMLInputElement>('.category')!
    expect(x.value).toBe('0,7')
    clearToast()
    x.value = '1.234,5'
    await fireEvent.change(x)
    expect([x.value, lastToast()]).toEqual(['1234,5', null])
    x.value = '1.5'
    await fireEvent.change(x)
    expect(x.value).toBe('')
    expect(lastToast()?.text).toBe('Cells left empty, as they hold no number: 1')
  } finally {
    localStorage.removeItem(REGION_KEY)
  }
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
