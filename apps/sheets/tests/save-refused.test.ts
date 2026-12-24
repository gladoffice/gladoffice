// SPDX-License-Identifier: Apache-2.0
// A save the canonical reader refuses is never written in place; the shell offers Save As
// (docs/spec/editors/spreadsheet.md, A refused workbook is never saved in place).
import { describe, expect, it } from 'vitest'
import { isSaveRefused } from '@gladoffice/platform/browser-limit'
import { NonCanonicalPart } from '@gladoffice/xlsx-gateway/glad/canonical-xml'
import type { WorkbookSaveRequest } from '../src/shared/desktop-api'
import { markRefused, readSaveRequest, saveFailure } from '../src/web/save-refused'
import { saveRequest } from './helpers/browser-save'

it('a save the canonical reader refuses is marked as refused', () => {
  // only the text crosses the engine worker, so the refusal is known by it
  const reason = new NonCanonicalPart(
    'xl/worksheets/sheet1.xml',
    'a prefixed element <x:worksheet>',
  ).message
  const refused = saveFailure(reason)
  expect(isSaveRefused(refused)).toBe(true)
  expect(refused.message).toBe(reason)
  const other = saveFailure('The save target is locked by another program')
  expect(isSaveRefused(other)).toBe(false)
  expect(other.message).toBe('The save target is locked by another program')
  // a capture path's error (a converted workbook's value strip) is marked the same way
  expect(isSaveRefused(markRefused(new Error(reason)))).toBe(true)
  const kept = new TypeError('other')
  expect(markRefused(kept)).toBe(kept)
})

describe('a request the save check refuses (spreadsheet.md, Limits)', () => {
  const cell = (row: number, over: object = {}) => ({
    sheetId: 'sheet-1',
    row,
    column: 1,
    writeValue: true,
    value: 'x',
    ...over,
  })
  const request = (edits: unknown[], over: object = {}): WorkbookSaveRequest =>
    ({
      ...saveRequest('5d4f6f7a-1c2b-4e3d-9a8f-0b1c2d3e4f5a', [cell(0)]),
      edits,
      ...over,
    }) as WorkbookSaveRequest
  const names = new Map([['sheet-1', 'Data']])
  const tooLong = cell(4, { formula: 'x'.repeat(9_000) })

  it('says the sheet and the cell in a sentence, never the check\u2019s own words', () => {
    const read = (over: object = {}) =>
      readSaveRequest(request([cell(0), tooLong], over), names, false)
    expect(() => read()).toThrow(/^The workbook was not saved, .* at Data!B5\. /)
    const renamed = [{ kind: 'rename-sheet', sheetId: 'sheet-1', newName: 'Sales' }]
    expect(() => read({ sheetOps: renamed })).toThrow(/ at Sales!B5\. /)
    const height = { sheetId: 'sheet-1', kind: 'set-row-size', start: 0, end: 0, size: 999 }
    expect(() => readSaveRequest(request([], { structuralOps: [height] }), names, false)).toThrow(
      / at Data\. /,
    )
  })

  it('a recovery copy is written without the part at fault', () => {
    const { edits } = readSaveRequest(request([cell(0), tooLong, cell(6)]), names, true)
    expect(edits.map((edit) => edit.row)).toEqual([0, 6])
    const height = { sheetId: 'sheet-1', kind: 'set-row-size', start: 0, end: 0, size: 999 }
    expect(() =>
      readSaveRequest(request([cell(0)], { structuralOps: [height] }), names, true),
    ).toThrow(/ at Data\. /)
  })
})
