// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { sheetCsvToXlsxBuffer } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { run, tempDir } from './helpers'

async function workbook() {
  const file = join(tempDir(), 'book.xlsx')
  const zip = await JSZip.loadAsync(await sheetCsvToXlsxBuffer('x,y,1'))
  const runs =
    '<r><t>課き毛</t></r><rPh sb="0" eb="1"><r><t>カ</t></r></rPh><rPh sb="2" eb="3"><r><t>ケ</t></r></rPh>'
  const shared = 'xl/sharedStrings.xml'
  zip.file(
    shared,
    (await zip.file(shared)!.async('string')).replace(/<si>.*?<\/si>/, `<si>${runs}</si>`),
  )
  const sheet = 'xl/worksheets/sheet1.xml'
  zip.file(
    sheet,
    (await zip.file(sheet)!.async('string'))
      .replace(/<c r="B1".*?<\/c>/, `<c r="B1" t="inlineStr"><is>${runs}</is></c>`)
      .replace(/<c r="C1".*?<\/c>/, '<c r="C1"><f>LEN(A1)+LEN(B1)</f></c>'),
  )
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  return file
}

it('CSV excludes rich pronunciation guides from shared and inline cells', async () => {
  const file = await workbook()
  const result = await run(['convert', file, '--to', 'csv'])
  expect(result.code, result.stderr).toBe(0)
  expect(readFileSync(file.replace('.xlsx', '.csv'), 'utf8').trim()).toBe('課き毛,課き毛,6')
})

it('a kana edit keeps readings of untouched letters', async () => {
  const file = await workbook()
  const ops = file + '.json'
  writeFileSync(
    ops,
    JSON.stringify([
      { op: 'findReplace', range: 'A1', find: 'き', replace: 'さな' },
      { op: 'setCell', address: 'B1', value: '課毛' },
    ]),
  )
  const result = await run(['sheet', 'apply', file, '--ops', ops])
  expect(result.code, result.stderr).toBe(0)
  const zip = await JSZip.loadAsync(readFileSync(file))
  const xml = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
  const cell = xml.match(/<c r="A1".*?<\/c>/)![0]
  expect(cell).toContain('課さな毛')
  expect(cell).toContain('sb="0" eb="1"')
  expect(cell).toContain('sb="3" eb="4"')
  const inline = xml.match(/<c r="B1".*?<\/c>/)![0]
  expect(inline).toContain('課毛')
  expect(inline).toContain('sb="1" eb="2"')
})
