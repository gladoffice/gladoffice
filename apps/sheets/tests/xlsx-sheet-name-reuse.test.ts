// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import { applyCellEditsToXlsx, type CellEdit } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { buildSheetsFixture } from './fixture-builder'

// Every payload names a sheet by its final name, as the renames run first. So a new sheet may take
// the old name of a sheet renamed in the same save, which upstream refuses.
const RENAME_AND_REUSE = {
  renames: [{ sheetName: 'Data', newName: 'Numbers' }],
  additions: [{ name: 'Data' }],
  removals: [],
  order: ['Numbers', 'Other', 'My Sheet', 'Data'],
}
const VALUE: CellEdit = {
  sheetName: 'Data',
  row: 9,
  column: 0,
  writeValue: true,
  cell: { value: 'the-value' },
}

async function sheetText(buffer: Buffer, sheetName: string): Promise<string> {
  const zip = await JSZip.loadAsync(buffer)
  const workbook = (await zip.file('xl/workbook.xml')?.async('text')) ?? ''
  const rels = (await zip.file('xl/_rels/workbook.xml.rels')?.async('text')) ?? ''
  const id = new RegExp(`<sheet\\b[^>]*name="${sheetName}"[^>]*r:id="([^"]+)"`).exec(workbook)?.[1]
  const target = new RegExp(`Id="${id}"[^>]*Target="([^"]+)"`).exec(rels)?.[1]
  return (await zip.file(`xl/${target}`)?.async('text')) ?? ''
}

async function sheetNames(buffer: Buffer): Promise<string[]> {
  const zip = await JSZip.loadAsync(buffer)
  const workbook = (await zip.file('xl/workbook.xml')?.async('text')) ?? ''
  return [...workbook.matchAll(/<sheet\b[^>]*name="([^"]+)"/g)].map((match) => match[1]!)
}

describe('a new sheet that takes the old name of a sheet renamed in the same save', () => {
  it('gets the values, rows and page setup named by that name', async () => {
    const mutation = await applyCellEditsToXlsx(
      await buildSheetsFixture(),
      [VALUE],
      [{ sheetName: 'Data', ops: [{ kind: 'insert-rows', index: 0, count: 1 }] }],
      [],
      RENAME_AND_REUSE,
      [],
      [],
      [],
      [],
      [],
      null,
      [{ sheetName: 'Data', orientation: 'landscape' }],
    )
    const added = await sheetText(mutation.buffer, 'Data')
    expect(added).toContain('the-value')
    expect(added).toContain('orientation="landscape"')
    const renamed = await sheetText(mutation.buffer, 'Numbers')
    expect(renamed).not.toContain('the-value')
    expect(renamed).not.toContain('landscape')
  })
})

describe('sheet plans that stay unambiguous', () => {
  // Nothing names either sheet, so nothing can land on the wrong one; the
  // CLI's `sheet apply` saves this batch as well (packages/cli xlsx-mixed-batch).
  it('saves the rename and the new sheet when no state names them', async () => {
    const mutation = await applyCellEditsToXlsx(
      await buildSheetsFixture(),
      [],
      [],
      [],
      RENAME_AND_REUSE,
    )
    expect(await sheetNames(mutation.buffer)).toEqual(['Numbers', 'Other', 'My Sheet', 'Data'])
  })

  it('saves a value on a renamed sheet next to a new sheet with another name', async () => {
    const mutation = await applyCellEditsToXlsx(
      await buildSheetsFixture(),
      [{ ...VALUE, sheetName: 'Numbers' }],
      [],
      [],
      {
        renames: [{ sheetName: 'Data', newName: 'Numbers' }],
        additions: [{ name: 'Fresh' }],
        removals: [],
        order: ['Numbers', 'Other', 'My Sheet', 'Fresh'],
      },
    )
    expect(await sheetText(mutation.buffer, 'Numbers')).toContain('the-value')
    expect(await sheetText(mutation.buffer, 'Fresh')).not.toContain('the-value')
  })

  it('saves a swap of two names, with the value on the sheet it was typed on', async () => {
    const mutation = await applyCellEditsToXlsx(
      await buildSheetsFixture(),
      [{ ...VALUE, sheetName: 'Other' }],
      [],
      [],
      {
        renames: [
          { sheetName: 'Data', newName: 'Other' },
          { sheetName: 'Other', newName: 'Data' },
        ],
        additions: [],
        removals: [],
        order: ['Other', 'Data', 'My Sheet'],
      },
    )
    expect(await sheetText(mutation.buffer, 'Other')).toContain('the-value')
    expect(await sheetText(mutation.buffer, 'Data')).not.toContain('the-value')
  })

  // A removed sheet carries no states (the renderer drops them), so a new sheet
  // reusing its name is the only sheet that name can mean.
  it('saves a new sheet that takes a removed sheet name, with its values on the new sheet', async () => {
    const mutation = await applyCellEditsToXlsx(
      await buildSheetsFixture(),
      [{ ...VALUE, sheetName: 'Other' }],
      [],
      [],
      {
        renames: [],
        additions: [{ name: 'Other' }],
        removals: ['Other'],
        order: ['Data', 'My Sheet', 'Other'],
      },
    )
    expect(await sheetNames(mutation.buffer)).toEqual(['Data', 'My Sheet', 'Other'])
    expect(await sheetText(mutation.buffer, 'Other')).toContain('the-value')
  })
})
