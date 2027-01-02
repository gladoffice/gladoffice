// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The PivotTable dialog: a value filter belongs to its value row, so removing an
// earlier value keeps the filter on the value it was set for.
import { afterEach, expect, it, vi } from 'vitest'
import PivotDialog from '../src/chrome/dialogs/PivotDialog.svelte'
import type { OoXmlPivotConfig } from '../src/renderer/dialog-models'
import { click, mountChromePart, type Mounted } from './chrome-harness'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.destroy()
  mounted = undefined
})

function pick(dropdown: HTMLElement, value: string): void {
  click(dropdown.querySelector('.gs-dd-btn')!)
  click(dropdown.querySelector(`.gs-dd-item[data-value="${value}"]`)!)
}

function openDialog(): { target: HTMLElement; created: () => OoXmlPivotConfig | undefined } {
  let created: OoXmlPivotConfig | undefined
  mounted = mountChromePart(
    PivotDialog,
    {},
    {
      actions: {
        sourceRange: () => 'A1:C5',
        pivotFields: () => [
          { label: 'Region', colIndex: 0 },
          { label: 'Sales', colIndex: 1 },
          { label: 'Cost', colIndex: 2 },
        ],
        createPivot: (config) => {
          created = config
          return null
        },
      },
    },
  )
  return { target: mounted.target, created: () => created }
}

/** The rows of the Values box, each with its own field, aggregate and filter. */
const valuesBox = (target: HTMLElement) =>
  target.querySelectorAll<HTMLElement>('.pivot-fieldset')[2]!
const valueRows = (target: HTMLElement) => [
  ...valuesBox(target).querySelectorAll<HTMLElement>(':scope > .pivot-row'),
]
const addValue = (target: HTMLElement) =>
  click(valuesBox(target).querySelector<HTMLElement>('.pivot-add')!)
const dropdowns = (row: HTMLElement) => [...row.querySelectorAll<HTMLElement>('.gs-dd')]

it('a value filter stays on its value when an earlier value is removed', () => {
  const { target, created } = openDialog()
  addValue(target)
  expect(valueRows(target)).toHaveLength(2)
  // the second value sums Cost and keeps its top 10
  pick(dropdowns(valueRows(target)[1]!)[0]!, '2')
  pick(dropdowns(valueRows(target)[1]!).at(-1)!, 'top')
  // removing the first value moves Cost, and its filter, to index 0
  click(valueRows(target)[0]!.querySelector<HTMLElement>('.pivot-mini')!)
  expect(valueRows(target)).toHaveLength(1)
  click(target.querySelector<HTMLElement>('.gladoffice-dialog-primary')!)
  expect(created()?.values).toEqual([{ fieldIndex: 2, agg: 'sum' }])
  expect(created()?.valueFilters).toEqual([{ valueIndex: 0, rule: { op: 'top', count: 10 } }])
})

it('a value filter chosen and taken back leaves an edited PivotTable as it was', () => {
  const editPivot = vi.fn(() => null)
  mounted = mountChromePart(
    PivotDialog,
    {
      seed: {
        sourceRange: 'A1:B5',
        fields: [
          { label: 'Region', colIndex: 0 },
          { label: 'Sales', colIndex: 1 },
        ],
        initial: {
          rowFieldIndices: [0],
          colFieldIndices: [],
          values: [{ fieldIndex: 1, agg: 'sum' }],
          targetCell: 'D1',
        },
      },
    },
    { actions: { editPivot } },
  )
  const filter = () => dropdowns(valueRows(mounted!.target)[0]!).at(-1)!
  pick(filter(), 'top')
  pick(filter(), '')
  click(mounted.target.querySelector<HTMLElement>('.gladoffice-dialog-primary')!)
  expect(editPivot).not.toHaveBeenCalled()
})

it('removing a filtered value drops its filter', () => {
  const { target, created } = openDialog()
  addValue(target)
  pick(dropdowns(valueRows(target)[0]!).at(-1)!, 'greaterThan')
  click(valueRows(target)[0]!.querySelector<HTMLElement>('.pivot-mini')!)
  click(target.querySelector<HTMLElement>('.gladoffice-dialog-primary')!)
  expect(created()?.values).toEqual([{ fieldIndex: 0, agg: 'sum' }])
  expect(created()?.valueFilters).toEqual([])
})
