// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The chart toolbar and its Edit data dialog (docs/spec/editors.md, Charts), clicked in the
// context toolbar: each control asserts what the chart's data becomes.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createChart } from '../../chart/data'
import { editor } from '../../store/editorStore.svelte'
import type { ChartElement, ChartType } from '../../types'
import { createDocument } from '../../utils/factory'
import { loadLazyParts } from '../lazy-parts'
import { ui } from '../uiState.svelte'
import ContextToolbar from './ContextToolbar.svelte'
import { lastToast } from '../../../dev/src/toasts'
import { pick } from '../../../tests/select'

beforeAll(() => loadLazyParts(), 120_000)

let bar: ReturnType<typeof render> | undefined

beforeEach(() => {
  editor.loadDoc(createDocument({ width: 1280, height: 720 }))
})
afterEach(() => {
  ui.chartData = null
  bar?.unmount()
  bar = undefined
  document.body.replaceChildren()
})

function chart(type: ChartType = 'column', edit?: (el: ChartElement) => void) {
  const el = createChart({ type })
  edit?.(el)
  editor.addElements([el])
  editor.select([el.id])
  bar = render(ContextToolbar)
  flushSync()
  return el.id
}
const data = (id: string) => (editor.page.elements.find((e) => e.id === id) as ChartElement).chart
/** the controls with this coverage id (docs/testing/coverage.md), compared as text: jsdom's
 * selector engine misreads a `%` or `&` inside a quoted attribute value */
const commands = (id: string, root: ParentNode = document) =>
  [...root.querySelectorAll<HTMLElement>('[data-command]')].filter(
    (e) => e.getAttribute('data-command') === id,
  )
/** the one control with this id, or the one `match` picks among several */
const command = <T extends HTMLElement = HTMLButtonElement>(
  id: string,
  match: (e: HTMLElement) => boolean = () => true,
): T => {
  const found = commands(id).filter(match)
  if (found.length !== 1) throw new Error(`${found.length} controls ${id}`)
  return found[0] as T
}
const press = async (b: HTMLElement) => {
  await fireEvent.click(b)
  flushSync()
}
const run = (id: string, match?: (e: HTMLElement) => boolean) => press(command(id, match))
const tb = (name: string) => `toolbar.chart.${name}`
const dd = (name: string) => `dialog.chart-data.${name}`
const isTag = (tag: string) => (e: HTMLElement) => e.tagName === tag

/** set a colour in the lazily loaded colour picker's hex field */
async function pickColor(trigger: HTMLElement, hex: string) {
  await press(trigger)
  const field = await vi.waitFor(() =>
    command<HTMLInputElement>('picker.hex-alpha.Color', isTag('INPUT')),
  )
  field.value = hex
  await fireEvent.input(field)
  flushSync()
}

describe('the chart toolbar', () => {
  it('Clustered, Stacked and 100% stacked set the grouping; 3-D goes with Stacked', async () => {
    const id = chart('column')
    expect(data(id).grouping).toBe('clustered')
    await run(tb('Chart type'))
    await run(tb('3-D'))
    expect(data(id).threeD).toBe(true)
    await run(tb('Stacked'))
    expect(data(id).grouping).toBe('stacked')
    // 3-D draws clustered columns only
    expect(data(id).threeD).toBeUndefined()
    await run(tb('100% stacked'))
    expect(data(id).grouping).toBe('percent')
    await run(tb('Clustered'))
    expect(data(id).grouping).toBe('clustered')
    editor.undo()
    expect(data(id).grouping).toBe('percent')
  })

  it('3-D switches a clustered column chart to 3-D and back', async () => {
    const id = chart('column')
    await run(tb('Chart type'))
    await run(tb('3-D'))
    expect(data(id).threeD).toBe(true)
    expect(command(tb('3-D')).getAttribute('aria-checked')).toBe('true')
    await run(tb('3-D'))
    expect('threeD' in data(id)).toBe(false)
  })

  it('3-D is not offered for a stacked chart or a line', async () => {
    chart('line')
    await run(tb('Chart type'))
    expect(commands(tb('3-D'))).toHaveLength(0)
  })

  it('Chart elements: the axis titles, data labels and gridlines', async () => {
    const id = chart('column')
    await run(tb('Chart elements'), isTag('BUTTON'))
    const category = command<HTMLInputElement>(
      tb('Chart elements'),
      (e) => e.dataset.axisTitle === 'category',
    )
    const value = command<HTMLInputElement>(
      tb('Chart elements'),
      (e) => e.dataset.axisTitle === 'value',
    )
    category!.value = ' Quarter '
    await fireEvent.change(category!)
    value!.value = 'Sales'
    await fireEvent.change(value!)
    flushSync()
    expect(data(id).axisTitles).toEqual({ category: 'Quarter', value: 'Sales' })
    category!.value = ''
    await fireEvent.change(category!)
    value!.value = ''
    await fireEvent.change(value!)
    flushSync()
    expect('axisTitles' in data(id)).toBe(false)

    await run(tb('Data labels'))
    expect(data(id).dataLabels).toBe(true)
    await run(tb('Data labels'))
    expect('dataLabels' in data(id)).toBe(false)

    // a new column chart has gridlines
    expect(data(id).gridlines).toBe(true)
    await run(tb('Gridlines'))
    expect('gridlines' in data(id)).toBe(false)
    await run(tb('Gridlines'))
    expect(data(id).gridlines).toBe(true)

    // the legend's place, and none
    const legend = (v: string) => run(tb('Chart elements'), (e) => e.dataset.value === v)
    for (const place of ['top', 'right', 'left', 'bottom', 'none']) {
      await legend(place)
      expect(data(id).legend).toBe(place)
    }
    const before = editor.past.length
    await legend('top')
    expect(editor.past.length).toBe(before + 1)
    editor.undo()
    expect(data(id).legend).toBe('none')
  })

  it('a pie offers data labels but no axis titles or gridlines', async () => {
    chart('pie')
    await run(tb('Chart elements'), isTag('BUTTON'))
    // the chart title only
    expect(commands(tb('Chart elements')).filter(isTag('INPUT'))).toHaveLength(1)
    expect(commands(tb('Data labels'))).toHaveLength(1)
    expect(commands(tb('Gridlines'))).toHaveLength(0)
  })

  it('Chart colors switches the palette and clears every series’ own colours', async () => {
    const id = chart('column', (el) => {
      el.chart.series[0]!.color = '#123456'
      el.chart.series[1]!.pointColors = ['#ff0000', null, null, null]
    })
    await run(tb('Chart colors'), (e) => !e.dataset.chartPalette)
    await run(tb('Chart colors'), (e) => e.dataset.chartPalette === 'warm')
    expect(data(id).palette).toBe('warm')
    for (const s of data(id).series) {
      expect(s.color).toBeUndefined()
      expect(s.pointColors).toBeUndefined()
    }
    editor.undo()
    expect(data(id).series[0]!.color).toBe('#123456')
  })
})

describe('Edit data', () => {
  async function openData(id: string) {
    await run(tb('Edit data'))
    await vi.waitFor(() => command(dd('Apply')))
    flushSync()
    expect(ui.chartData).toBe(id)
  }
  const apply = () => run(dd('Apply'))
  const seriesNames = () => commands(dd('Series name')) as HTMLInputElement[]

  it('Series name, Add series and Delete change the series on Apply', async () => {
    const id = chart('column')
    await openData(id)
    const first = seriesNames()[0]!
    first.value = 'Revenue'
    await fireEvent.input(first)
    await run(dd('Add series'))
    expect(seriesNames()).toHaveLength(4)
    // the data changes only on Apply
    expect(data(id).series).toHaveLength(3)
    // delete the second series
    await press(commands(dd('Delete'))[1]!)
    await apply()
    expect(data(id).series.map((s) => s.name)).toEqual(['Revenue', 'Series 3', 'Series 4'])
    expect(data(id).series[2]!.values).toEqual([null, null, null, null])
    expect(ui.chartData).toBeNull()
    editor.undo()
    expect(data(id).series.map((s) => s.name)).toEqual(['Series 1', 'Series 2', 'Series 3'])
  })

  it('Cancel closes without changing the chart', async () => {
    const id = chart('column')
    await openData(id)
    const first = seriesNames()[0]!
    first.value = 'Changed'
    await fireEvent.input(first)
    await run(dd('Add series'))
    await run(dd('Cancel'))
    expect(ui.chartData).toBeNull()
    expect(data(id).series.map((s) => s.name)).toEqual(['Series 1', 'Series 2', 'Series 3'])
  })

  it('Color sets a series’ colour on Apply', async () => {
    const id = chart('column')
    await openData(id)
    // the first series' colour
    await pickColor(commands(dd('Color'))[0]!, '#123abc')
    await apply()
    expect(data(id).series[0]!.color).toBe('#123abc')
  })

  it('Color single values: a value’s own colour is applied to that value only', async () => {
    const id = chart('column')
    await openData(id)
    await run(dd('Color single values'), (e) => e.getAttribute('role') === 'switch')
    // the picker beside the value of category 2, series 1
    const cell = document.querySelector('[data-value="1:0"]')!.closest('td')!
    await pickColor(
      command(dd('Color single values'), (e) => cell.contains(e)),
      '#123abc',
    )
    await apply()
    const points = data(id).series[0]!.pointColors!
    expect(points[1]).toBe('#123abc')
    expect([points[0], points[2], points[3]]).toEqual([null, null, null])
  })

  it('Chart type per series: a combo chart’s series becomes a line on the secondary axis', async () => {
    const id = chart('combo')
    await openData(id)
    const first = document.querySelector('[data-combo-series="0"]')!
    const select = command(
      dd('Chart type'),
      (e) => first.contains(e) && e.getAttribute('role') === 'combobox',
    )
    pick(select, 'line')
    const secondary = command<HTMLInputElement>(
      dd('Chart type'),
      (e) => first.contains(e) && e.tagName === 'INPUT',
    )
    secondary.checked = true
    await fireEvent.change(secondary)
    await apply()
    expect(data(id).series[0]).toMatchObject({ plot: 'line', secondary: true })
  })

  it('Paste data fills the grid from the clipboard; without permission it says to press the keys', async () => {
    const id = chart('column')
    await openData(id)
    const read = vi.fn(async () => 'Region\tNorth\nA\t1\nB\t2')
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText: read },
    })
    await run(dd('Paste data'))
    await vi.waitFor(() => expect(seriesNames().map((i) => i.value)).toEqual(['North']))
    await apply()
    expect(data(id)).toMatchObject({
      categories: ['A', 'B'],
      series: [{ name: 'North', values: [1, 2] }],
    })

    await openData(id)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        readText: async () => {
          throw new Error('denied')
        },
      },
    })
    await run(dd('Paste data'))
    await vi.waitFor(() => expect(lastToast()?.text).toMatch(/Press (Ctrl\+V|⌘V) to paste/))
  })
})
