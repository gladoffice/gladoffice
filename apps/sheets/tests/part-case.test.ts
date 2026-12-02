// SPDX-License-Identifier: Apache-2.0
// Entry names renamed to the spelling the package's relationships use (src/web/part-case.ts;
// docs/spec/editors/spreadsheet.md, Part names in any letter case).
import { expect, it } from 'vitest'
import { unzipSync, zipSync } from 'fflate'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { partCaseRenames, renameZipEntries } from '../src/web/part-case'

async function renamed(bytes: Uint8Array) {
  const entries = unzipSync(bytes)
  const renames = await partCaseRenames(
    Object.keys(entries),
    async (names) => new Map(names.map((name) => [name, new TextDecoder().decode(entries[name])])),
  )
  return { renames, out: renameZipEntries(bytes, renames) }
}

it("a mis-cased worksheet part alone is renamed to its relationship's spelling", async () => {
  const parts = unzipSync(new Uint8Array(await blankXlsxBuffer('Data')))
  const sheet = parts['xl/worksheets/sheet1.xml']!
  delete parts['xl/worksheets/sheet1.xml']
  parts['xl/worksheets/Sheet1.xml'] = sheet
  const bytes = zipSync(parts)
  const { renames, out } = await renamed(bytes)
  expect([...renames]).toEqual([['xl/worksheets/Sheet1.xml', 'xl/worksheets/sheet1.xml']])
  expect(out.length).toBe(bytes.length)
  const after = unzipSync(out)
  expect(after['xl/worksheets/sheet1.xml']).toEqual(sheet)
  expect(after['xl/worksheets/Sheet1.xml']).toBeUndefined()
  // the input is left as it was
  expect(Object.keys(unzipSync(bytes))).toContain('xl/worksheets/Sheet1.xml')
})

it('a well-spelled workbook needs no rename', async () => {
  const { renames } = await renamed(new Uint8Array(await blankXlsxBuffer('Data')))
  expect(renames.size).toBe(0)
})

it('a content-type override names a part no relationship reaches', async () => {
  const parts = unzipSync(new Uint8Array(await blankXlsxBuffer('Data')))
  parts['xl/Extra.xml'] = new TextEncoder().encode('<extra/>')
  const types = new TextDecoder().decode(parts['[Content_Types].xml'])
  parts['[Content_Types].xml'] = new TextEncoder().encode(
    types.replace(
      '</Types>',
      '<Override PartName="/xl/extra.xml" ContentType="application/xml"/></Types>',
    ),
  )
  const { renames } = await renamed(zipSync(parts))
  expect([...renames]).toEqual([['xl/Extra.xml', 'xl/extra.xml']])
})
