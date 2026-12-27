// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const matrix = resolve(__dirname, '../../../e2e/fixtures/conversion-matrix')
async function check(path: string, lost: string) {
  const result = await run([
    'convert',
    path,
    '--to',
    'xlsx',
    '--out',
    join(tempDir(), 'copy.xlsx'),
    '--json',
  ])
  expect(result.code, result.stdout + result.stderr).toBe(0)
  expect(result.json().warnings ?? []).toEqual(
    lost ? [{ code: 'legacy_sheet_loss', message: 'The XLSX copy omits: ' + lost + '.' }] : [],
  )
}

it('convert names only the workbook features lost in the copy', async () => {
  const source = join(matrix, 'matrix.ods')
  const entries = unzipSync(readFileSync(source))
  entries['content.xml'] = strToU8(
    strFromU8(entries['content.xml']!).replace(
      '<text:p>',
      '<office:annotation><text:p>Note</text:p></office:annotation><text:p>',
    ),
  )
  const path = join(tempDir(), 'note.ods')
  writeFileSync(path, zipSync(entries))
  await check(path, 'notes')
  await check(join(matrix, 'matrix.xls'), 'headers, footers')
  for (const ext of ['ods', 'xlsb']) await check(join(matrix, 'matrix.' + ext), '')
})

it('distinguishes XLSB picture, note and link relationships from a drawing alone', async () => {
  const entries = unzipSync(readFileSync(join(matrix, 'matrix.xlsb')))
  const path = join(tempDir(), 'drawing.xlsb')
  const relationships = (...types: string[]) =>
    strToU8(
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${types.map((type, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="part${i}"/>`).join('')}</Relationships>`,
    )
  entries['xl/worksheets/_rels/sheet1.bin.rels'] = relationships('drawing')
  writeFileSync(path, zipSync(entries))
  await check(path, '')
  entries['xl/worksheets/_rels/sheet1.bin.rels'] = relationships('drawing', 'comments', 'hyperlink')
  entries['xl/drawings/_rels/drawing1.xml.rels'] = relationships('image')
  writeFileSync(path, zipSync(entries))
  await check(path, 'notes, links, pictures')
})
