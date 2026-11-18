// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The chart's right-click menu (chart-visual.tsx): Format Selection and Select Data
// open the chart panels for that chart, Add/Delete Data Labels edits the chart's
// labels, and Delete Chart removes it (editable-frame.tsx passes onRemove, which runs
// the same `{ remove: true }` shape edit as Chart Design › Delete Chart).
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChartVisual, type ChartMetadata } from '../src/renderer/workbook-visuals/chart-visual'
import { EditableShapeVisual } from '../src/renderer/workbook-visuals/editable-frame'
import type { WorkbookVisualObject } from '../src/shared/desktop-api'
import { setChartDialogListener } from '../src/renderer/visual-state'
import { setModuleLang } from '../src/renderer/i18n/locale'
import { translateSheets, type StringKey } from '../src/renderer/i18n/strings'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const en = (key: StringKey): string => translateSheets('en', key)

let root: Root | null = null
afterEach(() => {
  act(() => root?.unmount())
  root = null
  setChartDialogListener(null)
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

const bar = (dataLabels?: ChartMetadata['dataLabels']): ChartMetadata =>
  ({
    chartTypes: ['barChart'],
    barDirection: 'col',
    ...(dataLabels ? { dataLabels } : {}),
    series: [{ name: 'Sales', categories: ['A', 'B'], values: [1, 2] }],
  }) as unknown as ChartMetadata

const pie = (): ChartMetadata =>
  ({
    chartTypes: ['pieChart'],
    series: [{ name: 'Share', categories: ['A', 'B'], values: [1, 2] }],
  }) as unknown as ChartMetadata

/** Renders a file chart (chartPath is its edit key) and right-clicks it. */
function openMenu(chart: ChartMetadata) {
  setModuleLang('en')
  const onEdit = vi.fn()
  const onRemove = vi.fn()
  const dialogs: [string, string][] = []
  setChartDialogListener((editKey, dialog) => void dialogs.push([editKey, dialog]))
  const host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  act(() =>
    root!.render(
      createElement(ChartVisual, {
        chart,
        visualId: 'chart-1',
        chartPath: 'xl/charts/chart1.xml',
        chartEditing: { edits: new Map(), onEdit },
        onRemove,
      }),
    ),
  )
  const figure = host.querySelector('figure.xlsx-chart')!
  act(() => {
    figure.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 30 }),
    )
  })
  const items = () => [...document.querySelectorAll<HTMLButtonElement>('.chart-menu button')]
  const pick = (label: string) => {
    const item = items().find((button) => button.textContent === label)
    if (!item) throw new Error(`no menu item ${label}: ${items().map((b) => b.textContent)}`)
    act(() => item.click())
  }
  return { onEdit, onRemove, dialogs, items, pick }
}

describe('chart context menu', () => {
  it('Format Selection opens the Format pane for this chart and closes the menu', () => {
    const menu = openMenu(bar())
    menu.pick(en('appFormatSelection'))
    expect(menu.dialogs).toEqual([['xl/charts/chart1.xml', 'format']])
    expect(menu.items()).toEqual([])
  })

  it('Select Data opens the Select Data panel for this chart', () => {
    const menu = openMenu(bar())
    menu.pick(en('appSelectData'))
    expect(menu.dialogs).toEqual([['xl/charts/chart1.xml', 'select-data']])
  })

  it('Delete Data Labels on a labelled chart turns the labels off', () => {
    const menu = openMenu(bar('value'))
    menu.pick(en('appDeleteDataLabels'))
    expect(menu.onEdit).toHaveBeenCalledWith('xl/charts/chart1.xml', { dataLabels: 'none' })
  })

  it('Add Data Labels shows values on a bar chart and category with percent on a pie', () => {
    const barMenu = openMenu(bar())
    barMenu.pick(en('appAddDataLabels'))
    expect(barMenu.onEdit).toHaveBeenCalledWith('xl/charts/chart1.xml', { dataLabels: 'value' })
    act(() => root!.unmount())
    const pieMenu = openMenu(pie())
    pieMenu.pick(en('appAddDataLabels'))
    expect(pieMenu.onEdit).toHaveBeenCalledWith('xl/charts/chart1.xml', {
      dataLabels: 'category-percent',
    })
  })

  it('Delete Chart removes the chart through the frame', () => {
    const menu = openMenu(bar())
    expect(menu.items().map((item) => item.textContent)).toEqual([
      en('appFormatSelection'),
      en('appSelectData'),
      en('appAddDataLabels'),
      en('appDeleteChart'),
    ])
    menu.pick(en('appDeleteChart'))
    expect(menu.onRemove).toHaveBeenCalledTimes(1)
    expect(menu.onEdit).not.toHaveBeenCalled()
  })

  it('Delete Chart in the editable frame sends the remove edit for that chart', () => {
    setModuleLang('en')
    // the frame sizes the chart to its box; jsdom has no layout
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    const onEdit = vi.fn(() => true)
    const visual = {
      id: 'chart-1',
      sheetId: 'sheet-1',
      kind: 'chart',
      chartPath: 'xl/charts/chart1.xml',
      chart: bar(),
    } as unknown as WorkbookVisualObject
    const host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
    act(() =>
      root!.render(
        createElement(EditableShapeVisual, {
          file: {} as never,
          visual,
          worksheet: {} as never,
          allowText: false,
          chartEditing: { edits: new Map(), onEdit: vi.fn() },
          onEdit,
        }),
      ),
    )
    act(() => {
      host
        .querySelector('figure.xlsx-chart')!
        .dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: 40,
            clientY: 30,
          }),
        )
    })
    const item = [...document.querySelectorAll<HTMLButtonElement>('.chart-menu button')].find(
      (button) => button.textContent === en('appDeleteChart'),
    )!
    act(() => item.click())
    expect(onEdit).toHaveBeenCalledTimes(1)
    expect(onEdit).toHaveBeenCalledWith('chart-1', { remove: true })
  })
})
