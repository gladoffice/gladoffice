// SPDX-License-Identifier: Apache-2.0
import { writeFile } from 'node:fs/promises'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import JSZip from 'jszip'
import { expect, it } from 'vitest'

import { applyDvRules, type DvWireRule } from '@gladoffice/xlsx-gateway/gateway/xlsx-dv'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { workbookFileSchema, workbookRangeResultSchema } from '../src/shared/desktop-api'
import { XlsxTestEngine } from './xlsx-wasm-engine'

const SHEET = 'xl/worksheets/sheet1.xml'

it('an extended validation rule is read, edited and read again', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'x14-dv-'))
  const engine = new XlsxTestEngine()
  const zip = await JSZip.loadAsync(await blankXlsxBuffer())
  const save = async (rules: DvWireRule[]) => {
    const xml = applyDvRules(await zip.file(SHEET)!.async('string'), rules)
    zip.file(SHEET, xml)
    return xml
  }
  const read = async () => {
    const path = join(directory, 'book.xlsx')
    await writeFile(path, await zip.generateAsync({ type: 'nodebuffer' }))
    const { sessionId, sheets } = workbookFileSchema.parse(await engine.open(path))
    const range = { startRow: 0, endRow: 9, startColumn: 0, endColumn: 1 }
    const { dataValidations } = workbookRangeResultSchema.parse(
      await engine.readRange({ sessionId, sheetId: sheets[0]!.id, range }),
    )
    await engine.close(sessionId)
    return dataValidations.map(({ ruleType, formulas, ranges }) => ({ ruleType, formulas, ranges }))
  }
  const list = (source: string, endRow: number): DvWireRule => ({
    ranges: [{ startRow: 0, endRow, startColumn: 0, endColumn: 0 }],
    rule: { type: 'list', formula1: `=${source}` },
  })
  try {
    for (const [source, endRow] of [
      ['Lists!$A$1:$A$4', 4],
      ['Lists!$B$1:$B$9', 8],
    ] as const) {
      const rule = list(source, endRow)
      expect(await save([rule])).toContain('<x14:dataValidation ')
      expect(await read()).toEqual([
        { ruleType: 'list', formulas: [source], ranges: rule.ranges },
      ])
    }
    expect(await save([])).not.toContain('dataValidation')
    expect(await read()).toEqual([])
  } finally {
    engine.stop()
    rmSync(directory, { recursive: true, force: true })
  }
})
