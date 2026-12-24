// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Edit data (docs/spec/editors.md, Charts).
import { cleanup, fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import { createChart } from '../../chart/data'
import * as overlays from '../overlays.svelte'
import { ui } from '../uiState.svelte'
import { chartHolds } from './chart-room'
import ChartControls from './ChartControls.svelte'
import ChartDataDialog from './ChartDataDialog.svelte'

const wide = (categories: number, series: number) => {
  const el = createChart({ type: 'column' })
  el.chart.categories = Array.from({ length: categories }, (_, i) => `c${i}`)
  el.chart.series = Array.from({ length: series }, (_, i) => ({
    name: `s${i}`,
    values: el.chart.categories.map(() => 1),
  }))
  return el
}
const click = (selector: string) =>
  fireEvent.click(document.querySelector<HTMLButtonElement>(selector)!)
const FULL = 'A chart holds at most 1,000 categories and 255 series'

it('a chart that is full says so, and keeps what it has over the limit', async () => {
  const toast = vi.spyOn(overlays, 'toast').mockReturnValue(undefined as never)
  const rows = () => document.querySelectorAll('input.category').length
  render(ChartDataDialog, { open: true, onClose: () => {}, el: wide(1001, 1) })
  flushSync()
  await click('[data-add-category]')
  expect(toast.mock.calls).toEqual([[FULL]])
  await click('[data-add-series]')
  expect(rows()).toBe(1001)
  expect(document.querySelectorAll('input.series-name')).toHaveLength(2)
  cleanup()

  render(ChartDataDialog, { open: true, onClose: () => {}, el: wide(1, 255) })
  flushSync()
  await click('[data-add-series]')
  expect(document.querySelectorAll('input.series-name')).toHaveLength(255)
  cleanup()

  render(ChartControls, { el: wide(256, 1) })
  flushSync()
  await click('[data-command="toolbar.chart.Switch Row/Column"]')
  expect(toast.mock.calls).toEqual([[FULL], [FULL], [FULL]])
  toast.mockRestore()
}, 60_000)

it("a chart in a PowerPoint deck has PowerPoint's limits", () => {
  const toast = vi.spyOn(overlays, 'toast').mockReturnValue(undefined as never)
  ui.pptx = true
  const { chart } = createChart({ type: 'line' })
  expect(chartHolds(chart, 1500, 3)).toBe(true)
  expect(toast).not.toHaveBeenCalled()
  expect(chartHolds(chart, 4, 256)).toBe(false)
  expect(toast.mock.calls[0]![0]).toContain('A PowerPoint chart')
  ui.pptx = false
  toast.mockRestore()
})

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
