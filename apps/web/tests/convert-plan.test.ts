// SPDX-License-Identifier: Apache-2.0
// What the Batch convert page offers (docs/spec/conversions.md, 10.2).
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { PDF_PICTURE_START, firstTarget, listFile, startMode, targetsOf } from '../src/convert-plan'

it("pictures to PDF start from the PDF editor's Add files values", () => {
  const model = readFileSync(
    new URL('../../pdf/src/app/add-files/model.ts', import.meta.url),
    'utf8',
  )
  expect(model).toContain(
    `DEFAULT_OPTIONS: AddFilesOptions = { imagePage: '${PDF_PICTURE_START.pageSize}', imageMargin: ${PDF_PICTURE_START.margin},`,
  )
})

it('a list of two categories starts per type, unless the route chose a target', () => {
  const files = [listFile(new File([], 'a.docx')), listFile(new File([], 'b.png'))]
  expect(startMode(files.slice(0, 1))).toBe('all')
  expect(startMode(files)).toBe('per-type')
  expect(startMode(files, 'pdf')).toBe('all')
  // a menu starts at the first target that is not the files' own format
  const sheets = [listFile(new File([], 'c.xlsx'))]
  expect(firstTarget(sheets, targetsOf(sheets))).not.toBe('xlsx')
  // a file no kind opens reaches nothing
  expect(listFile(new File([], 'd.bin'))).toMatchObject({ choices: [] })
  expect(listFile(new File([], 'd.bin')).category).toBeUndefined()
})
