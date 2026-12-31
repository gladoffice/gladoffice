// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Floating panels
import { expect, it } from 'vitest'
import { dialogOfSelection } from '../src/renderer/app/chrome-echo'

it('the open Format pane follows the selected chart', () => {
  const open = { kind: 'format', editKey: 'xl/charts/chart1.xml' } as const
  const inFile = { id: 'b', kind: 'chart', chartPath: 'xl/charts/chart2.xml' } as const
  expect(dialogOfSelection(open, inFile)?.editKey).toBe('xl/charts/chart2.xml')
  expect(dialogOfSelection(open, { id: 'new', kind: 'chart' })?.editKey).toBe('new')
  expect(dialogOfSelection(open, { id: 'c', kind: 'image' })).toBeNull()
  expect(dialogOfSelection(open, null)).toBeNull()
  expect(dialogOfSelection(null, inFile)).toBeNull()
  // Select Data is modal and stays with the chart it was opened for
  const data = { ...open, kind: 'select-data' } as const
  expect(dialogOfSelection(data, inFile)).toBe(data)
})
