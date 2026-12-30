// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import type { ChartDisplay, NewChart } from '@gladoffice/docx-engine'
import type { AgentToolCall } from '../../shared/ipc'
import { t } from '../../i18n/locale'
import { blockNumber } from '../block-numbers'
import { blockRangePositions } from '../doc-utils'
import type { ToolExecution } from '../tools'
import { fail } from './tool-helpers'

export function editChart(editor: Editor, input: AgentToolCall['input']): ToolExecution {
  const refuse = (reason: string) => fail(t('aiSumEditChart'), reason)
  const idx = Number(input.blockIndex)
  if (!Number.isInteger(idx) || idx < 0 || idx >= editor.state.doc.childCount) {
    return refuse('blockIndex invalid or out of range')
  }
  const node = editor.state.doc.child(idx)
  // native docx charts are passthrough blocks + chartDisplay; AI/UI-created ones are blockType 'chart'
  const display =
    node.type.name === 'docProtected' ? (node.attrs.chartDisplay as ChartDisplay | null) : null
  if (!display)
    return refuse(
      `block ${blockNumber(editor.state.doc, idx)} is not a chart (or the chart has no editable data cache)`,
    )
  if (display.displayOnly)
    return refuse(
      `block ${blockNumber(editor.state.doc, idx)} is a ${display.layout ?? 'newer'} chart of the file: this chart type is shown only, and new data could not be saved in it; change it in Word`,
    )
  const isNative = display.partPath !== '' // native chart part from docx: data-point structure is immutable
  const next: ChartDisplay = {
    ...display,
    categories: [...display.categories],
    series: display.series.map((s) => ({ ...s, values: [...s.values] })),
  }
  if (input.title !== undefined) next.title = String(input.title)
  if (input.categories !== undefined) {
    const cats = input.categories
    if (!Array.isArray(cats) || cats.length !== display.categories.length) {
      return refuse(
        `categories must match the original category count (${display.categories.length})`,
      )
    }
    cats.forEach((c, i) => {
      if (c != null) next.categories[i] = String(c)
    })
  }
  const serIn = Array.isArray(input.series)
    ? (input.series as ReadonlyArray<{
        index?: unknown
        name?: unknown
        values?: unknown
      } | null>)
    : []
  for (const s of serIn) {
    const si = Number(s?.index)
    const orig = display.series[si]
    if (!Number.isInteger(si) || !orig)
      return refuse(
        `series index ${s?.index} is invalid (${display.series.length} series in total)`,
      )
    if (s?.name !== undefined) next.series[si]!.name = String(s.name)
    if (s?.values !== undefined) {
      const values: unknown[] | null = Array.isArray(s.values) ? s.values : null
      if (!values || values.length !== orig.values.length) {
        return refuse(
          `values of series ${si} must match the original series length (${orig.values.length})`,
        )
      }
      for (let j = 0; j < values.length; j++) {
        const v = values[j]
        if (v == null) continue
        const n = Number(v)
        if (!Number.isFinite(n)) return refuse(`value ${j} of series ${si} is not a number`)
        if (isNative && orig.values[j] == null) {
          return refuse(
            `data point ${j} of series ${si} is empty in the original chart; empty points of a native chart cannot be written`,
          )
        }
        next.series[si]!.values[j] = n
      }
    }
  }
  // generated charts (genChart) update the spec in sync; the chart part is rebuilt from the new data on save
  const gen = node.attrs.genChart as NewChart | null
  const nextGen: NewChart | null = gen
    ? {
        ...gen,
        title: next.title ?? gen.title,
        categories: [...next.categories],
        series: next.series.map((s) => ({ name: s.name ?? '', values: [...s.values] })),
      }
    : null
  const { from } = blockRangePositions(editor, idx, idx)
  editor.view.dispatch(
    editor.state.tr.setNodeMarkup(from, undefined, {
      ...node.attrs,
      chartDisplay: next,
      genChart: nextGen,
    }),
  )
  return {
    output: `Updated the data of chart "${next.title ?? ''}" (changes are written back to the chart on save).`,
    mutated: true,
    summary: t('aiSumEditedChartData'),
  }
}
