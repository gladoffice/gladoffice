// SPDX-License-Identifier: Apache-2.0
// docs/spec/conversions.md, 6. Sheets: JSON and HTML
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

it('the HTML of a right-to-left sheet has column A at the right', async () => {
  const dir = tempDir()
  const [csv, xlsx, out] = ['in.csv', 'in.xlsx', 'out.html'].map((name) => join(dir, name)) as [
    string,
    string,
    string,
  ]
  const html = async () => {
    const result = await run(['convert', xlsx, '--to', 'html', '--out', out, '--force'])
    expect(result.code, result.stdout + result.stderr).toBe(0)
    return readFileSync(out, 'utf8')
  }
  writeFileSync(csv, 'المدينة,Name!,-12\n')
  expect((await run(['convert', csv, '--to', 'xlsx', '--out', xlsx])).code).toBe(0)
  const cells = '<tr><td>المدينة</td><td>Name!</td><td>-12</td></tr></table>'
  expect(await html()).toContain(`<table>${cells}`)
  const parts = unzipSync(readFileSync(xlsx))
  const name = 'xl/worksheets/sheet1.xml'
  const xml = strFromU8(parts[name]!)
  const view = '<sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews>'
  const mirrored = xml.replace(/<(?:sheetFormatPr|cols|sheetData)\b/, (next) => view + next)
  expect(mirrored).not.toBe(xml)
  writeFileSync(xlsx, zipSync({ ...parts, [name]: strToU8(mirrored) }))
  const page = await html()
  expect(page).toContain(`<table dir="rtl">${cells}`)
  // each cell reads from its own first letter: not "!Name" and "12-"
  expect(page).toMatch(/td \{[^}]*unicode-bidi: plaintext/)
})
