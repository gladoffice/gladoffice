// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// In-place editing of a chart block's title, series names, category labels and cached
// values. Apart from chart.ts so the chart drawing (chart.ts, chart-axes.ts, chart-plots.ts,
// chart-svg.ts), which loads on first use, imports nothing from the editor's extensions; not
// re-exported from protected-render.ts, which would put it in an import cycle with them
// (docs-word-fidelity.md, Budgets).

import type { ChartDisplay } from '@gladoffice/docx-engine'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import { countOpenText } from '../active-editor'
import {
  preventProtectedLineBreak,
  protectedText,
  type ProtectedContentEditor,
} from '../extensions/protected-editing'

/** Edit chart title / series names / category labels / cached values in place. */
export function wireChartEditing(
  dom: HTMLElement,
  getNode: () => PmNode,
  getPos: () => number | undefined,
  view: EditorView,
): (ProtectedContentEditor & { cleanup(): void }) | null {
  const chart = getNode().attrs.chartDisplay as ChartDisplay | null
  if (!chart || chart.displayOnly) return null
  const targets = Array.from(dom.querySelectorAll<HTMLElement>('.doc-chart-cell, .doc-chart-title'))
  if (targets.length === 0) return null

  const valueCells = targets.filter((target) => target.matches('.doc-chart-val'))
  // the reader stays out of Docs' first open: a chart's values are edited once it is there
  let numbers: typeof import('@gladoffice/platform/typed-number') | undefined
  // read as it is typed: a later Region reads the same text as another number
  const typed = new Map<HTMLElement, number | null>()
  for (const cell of valueCells)
    cell.addEventListener('input', () =>
      typed.set(cell, numbers?.readTypedNumber(protectedText(cell)) ?? null),
    )
  /** the values as the Region writes them, in place of a typed text that is no number too */
  const showValues = () => {
    const model = getNode().attrs.chartDisplay as ChartDisplay | null
    for (const cell of valueCells) {
      const value = model?.series[Number(cell.dataset.ser)]?.values[Number(cell.dataset.val)]
      if (numbers && value != null) cell.textContent = numbers.typedNumberText(value)
    }
  }
  const setEditable = (editable: boolean) => {
    for (const target of targets) {
      const ready = numbers || !valueCells.includes(target)
      target.setAttribute('contenteditable', editable && ready ? 'true' : 'false')
    }
    if (!editable) showValues()
  }
  if (valueCells.length)
    void import('@gladoffice/platform/typed-number').then((loaded) => {
      numbers = loaded
      showValues()
    })
  const { commit, settle } = countOpenText(dom, () => {
    const current = getNode()
    const model = current.attrs.chartDisplay as ChartDisplay | null
    if (!model) return
    const next: ChartDisplay = {
      ...model,
      categories: [...model.categories],
      series: model.series.map((s) => ({ ...s, values: [...s.values] })),
    }
    const title = dom.querySelector<HTMLElement>('.doc-chart-title')
    if (title && next.title !== undefined) next.title = protectedText(title).trim()
    for (const cat of Array.from(dom.querySelectorAll<HTMLElement>('.doc-chart-cat'))) {
      const c = parseInt(cat.dataset.cat ?? '', 10)
      if (c >= 0 && c < next.categories.length) next.categories[c] = protectedText(cat).trim()
    }
    for (const name of Array.from(
      dom.querySelectorAll<HTMLElement>('.doc-chart-name.doc-chart-cell'),
    )) {
      const s = parseInt(name.dataset.ser ?? '', 10)
      if (next.series[s]) next.series[s].name = protectedText(name).trim()
    }
    for (const [cell, value] of typed) {
      const s = parseInt(cell.dataset.ser ?? '', 10)
      const c = parseInt(cell.dataset.val ?? '', 10)
      const ser = next.series[s]
      // unparseable input keeps the original number instead of corrupting the cache
      if (value !== null && ser && c >= 0 && c < ser.values.length) ser.values[c] = value
    }
    typed.clear()
    if (JSON.stringify(next) === JSON.stringify(model)) return
    const pos = getPos()
    if (typeof pos !== 'number') return
    view.dispatch(
      view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, chartDisplay: next }),
    )
  })
  for (const target of targets) target.addEventListener('keydown', preventProtectedLineBreak)
  window.addEventListener('ai-docs-commit-tables', commit)
  return {
    setEditable,
    commit,
    cleanup: () => {
      for (const target of targets) target.removeEventListener('keydown', preventProtectedLineBreak)
      window.removeEventListener('ai-docs-commit-tables', commit)
      settle()
    },
  }
}
