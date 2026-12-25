// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, protectSheet
import { expect, it } from 'vitest'
import { applySheetProtection } from '../src/gateway/xlsx-protection'

const SHEET = '<worksheet><sheetData/></worksheet>'

it('drops a password beside protection that is off when it is switched on', () => {
  for (const off of ['', ' sheet="0"']) {
    const idle = SHEET.replace(
      '<sheetData/>',
      `<sheetData/><sheetProtection password="CBEB"${off} formatCells="0"/>`,
    )
    const on = applySheetProtection(idle, true)
    expect(on).toContain('<sheetProtection sheet="1" formatCells="0"/>')
    expect(applySheetProtection(on, false)).toBe(SHEET)
    expect(applySheetProtection(idle, false)).toBe(SHEET)
  }
})
