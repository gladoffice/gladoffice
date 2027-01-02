// SPDX-License-Identifier: Apache-2.0
// The CLI's TEXT answers as the editor's (docs/spec/editors/spreadsheet.md, TEXT): the engine
// formats with sheets-core's formatter, on the case table the editor's test runs too.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { XlsxEngineClient } from '../src/formats/xlsx-engine'
import { tempDir } from './helpers'

const cases = JSON.parse(
  readFileSync(join(__dirname, '../../sheets-core/tests/text-function-cases.json'), 'utf8'),
) as { code: string; value: number; expected: string }[]

const fixedDollar = JSON.parse(
  readFileSync(join(__dirname, '../../sheets-core/tests/fixed-dollar.json'), 'utf8'),
)

describe('TEXT in the CLI', () => {
  it('matches Excel on the shared case table', async () => {
    const path = join(tempDir(), 'text.xlsx')
    writeFileSync(path, await blankXlsxBuffer('S'))
    const client = new XlsxEngineClient()
    try {
      // test.xlsx (ed20d4741c89) A4: a code that is no format is an error
      const all = [...cases, { code: '#"°F""', value: 1.23, expected: '#VALUE!' }]
      const edits = all.map(({ code, value }, row) => ({
        sheet: 'S',
        row,
        column: 0,
        input: `=TEXT(${value},"${code.replaceAll('"', '""')}")`,
      }))
      for (const input of Object.keys(fixedDollar)) {
        edits.push({ sheet: 'S', row: edits.length, column: 0, input })
      }
      // the whole table runs in the engine's own tests (east_asian_text)
      const wide = {
        '=LENB("中文ab")': '6',
        '=ASC("ＡＢ　１")': 'AB 1',
        '=JIS("ｴｸｾﾙ 1")': 'エクセル　１',
        '=VALUE("１２３")': '123',
        '=DATEVALUE("２０２４／５／１")': '45413',
      }
      for (const input of Object.keys(wide)) {
        edits.push({ sheet: 'S', row: edits.length, column: 0, input })
      }
      const range = { startRow: 0, endRow: edits.length - 1, startColumn: 0, endColumn: 0 }
      const result = (await client.recalcCells({
        path,
        edits,
        reads: [{ sheet: 'S', range }],
      })) as {
        cells: { row: number; formatted: string }[]
      }
      const answers = result.cells.map((cell) => cell.formatted)
      expect(answers).toEqual([
        ...all.map((c) => c.expected),
        ...Object.values(fixedDollar),
        ...Object.values(wide),
      ])
    } finally {
      client.stop()
    }
  })
})
