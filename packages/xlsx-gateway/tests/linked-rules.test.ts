// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { applyCfRules, CfEditError } from '../src/gateway/xlsx-cf'

it('refuses a data bar moved to other cells, whose extended settings would stay behind', () => {
  const area = { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 }
  const bar = {
    type: 'dataBar',
    config: {
      min: { type: 'min' },
      max: { type: 'max' },
      positiveColor: '#638EC6',
      nativeColor: '#638EC6',
      isGradient: true,
    },
    isShowValue: true,
  }
  const at = (endRow: number) => ({
    ranges: [{ ...area, endRow }],
    stopIfTrue: false,
    rule: bar,
  })
  const dxfs = { internDxf: () => 0 }
  const plain = applyCfRules('<worksheet><sheetData/></worksheet>', [at(2)], dxfs)
  const extended = plain.replace(
    '</cfRule>',
    () =>
      '<extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}"><x14:id>{1}</x14:id></ext></extLst></cfRule>',
  )
  expect(applyCfRules(extended, [at(2)], dxfs)).toBe(extended)
  expect(() => applyCfRules(extended, [at(3)], dxfs)).toThrow(CfEditError)
  expect(applyCfRules(extended, [], dxfs)).not.toContain('cfRule')
})
