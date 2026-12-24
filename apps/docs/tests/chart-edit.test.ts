// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Editor } from '@tiptap/core'
import { parseDocx, patchChartPartXml, saveDocx } from '@gladoffice/docx-engine'
import { describe, expect, it, vi } from 'vitest'
import { buildChartDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { REGION_KEY } from '@gladoffice/platform/region'

async function chartEditor() {
  const source = await buildChartDocx()
  const parsed = await parseDocx(source)
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  // the values are edited once their reader is there
  await import('@gladoffice/platform/typed-number')
  await new Promise((resolve) => setTimeout(resolve))
  return { source, parsed, editor }
}

describe('embedded chart editing', () => {
  it('renders an SVG preview and a data grid for the chart block', async () => {
    const { editor } = await chartEditor()
    const chart = editor.view.dom.querySelector('.doc-protected-chart') as HTMLElement
    expect(chart).toBeTruthy()
    expect(chart.querySelector('.doc-chart-title')?.textContent).toBe('销售统计')
    // 6 slots - 1 gap; the part has no c:legend, so no legend swatches. The drawing loads
    // on first use (docs-print chunk), so the plot arrives a moment after the block
    await vi.waitFor(() => expect(chart.querySelectorAll('.doc-chart-svg rect').length).toBe(5))
    expect(chart.querySelectorAll('.doc-chart-cat').length).toBe(3)
    expect(chart.querySelectorAll('.doc-chart-val').length).toBe(5)
    expect(chart.querySelectorAll('.doc-chart-gap').length).toBe(1)
    editor.destroy()
  })

  it('double-click edits data and round-trips through a chart part patch', async () => {
    const { parsed, editor } = await chartEditor()
    const chart = editor.view.dom.querySelector('.doc-protected-chart') as HTMLElement
    const firstValue = chart.querySelector('.doc-chart-val') as HTMLElement
    expect(firstValue.getAttribute('contenteditable')).toBe('false')

    firstValue.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    firstValue.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 }))
    expect(firstValue.getAttribute('contenteditable')).toBe('true')
    firstValue.textContent = '150.5'
    const title = chart.querySelector('.doc-chart-title') as HTMLElement
    title.textContent = 'Annual <Sales> Report'
    const name = chart.querySelector('.doc-chart-name') as HTMLElement
    name.textContent = 'East Region 1'
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))

    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    expect(plan.chartPatches).toHaveLength(1)
    expect(plan.chartPatches[0]).toEqual({
      partPath: 'word/charts/chart1.xml',
      patch: {
        title: 'Annual <Sales> Report',
        series: [{ name: 'East Region 1', values: [150.5, null, null] }, null],
      },
    })

    const partXml = {
      'word/charts/chart1.xml': patchChartPartXml(
        parsed.extras.chartParts['word/charts/chart1.xml'],
        plan.chartPatches[0].patch,
      ),
    }
    const reparsed = await parseDocx(await saveDocx(parsed, plan.saveBlocks, { partXml }))
    const block = reparsed.blocks.find((b) => b.label === 'Chart')
    expect(block?.chartDisplay?.title).toBe('Annual <Sales> Report')
    expect(block?.chartDisplay?.series[0]).toEqual({
      name: 'East Region 1',
      values: [150.5, 88.5, 96],
    })
    expect(block?.chartDisplay?.series[1]).toEqual({ name: '华南', values: [70, null, 110] })
    editor.destroy()
  })

  it('keeps an untouched chart byte-stable', async () => {
    const { source, parsed, editor } = await chartEditor()
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    expect(plan.chartPatches).toHaveLength(0)
    expect(plan.changedCount).toBe(0)
    expect(await saveDocx(parsed, plan.saveBlocks)).toEqual(source)
    editor.destroy()
  })

  it('values are shown and read as the Region writes them', async () => {
    localStorage.setItem(REGION_KEY, 'DE')
    try {
      const { parsed, editor } = await chartEditor()
      const values = [...editor.view.dom.querySelectorAll<HTMLElement>('.doc-chart-val')]
      expect(values.map((cell) => cell.textContent)).toContain('88,5')
      values[0]!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 }))
      values[0]!.textContent = '1.234,5'
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
      const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
      expect(plan.chartPatches[0]!.patch.series![0]!.values).toEqual([1234.5, null, null])
      editor.destroy()
    } finally {
      localStorage.removeItem(REGION_KEY)
    }
  })

  it('unparseable numbers keep the original cached value', async () => {
    const { parsed, editor } = await chartEditor()
    const chart = editor.view.dom.querySelector('.doc-protected-chart') as HTMLElement
    const firstValue = chart.querySelector('.doc-chart-val') as HTMLElement
    firstValue.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 }))
    const shown = firstValue.textContent
    firstValue.textContent = 'abc'
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    expect(plan.chartPatches).toHaveLength(0)
    // the page shows what the file holds
    expect(firstValue.textContent).toBe(shown)
    editor.destroy()
  })
})
