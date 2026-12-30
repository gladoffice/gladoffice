// SPDX-License-Identifier: Apache-2.0
import { writeFile } from 'node:fs/promises'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import JSZip from 'jszip'
import { expect, it } from 'vitest'

import { applyDvRules, type DvWireRule } from '@gladoffice/xlsx-gateway/gateway/xlsx-dv'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { workbookRangeResultSchema } from '../src/shared/desktop-api'
import { workbookMetadata } from '../src/web/bridge'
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
    const bytes = await zip.generateAsync({ type: 'nodebuffer' })
    await writeFile(path, bytes)
    const raw = (await engine.open(path)) as Record<string, unknown>
    const { sessionId, sheets } = await workbookMetadata(raw, {
      id: path,
      name: 'book.xlsx',
      bytes,
    })
    const { rowCount, columnCount } = sheets[0]!
    const range = { startRow: 0, endRow: rowCount - 1, startColumn: 0, endColumn: columnCount - 1 }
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
      expect(await read()).toEqual([{ ruleType: 'list', formulas: [source], ranges: rule.ranges }])
    }
    expect(await save([])).not.toContain('dataValidation')
    expect(await read()).toEqual([])
  } finally {
    engine.stop()
    rmSync(directory, { recursive: true, force: true })
  }
})
