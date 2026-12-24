// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { applyCfRules, CfEditError } from '../src/gateway/xlsx-cf'
import { applyDvRules, DvEditError } from '../src/gateway/xlsx-dv'
import { handsMirrorBack, unreadRules } from '../src/glad/unread-parts'

const X14 =
  '<extLst><ext uri="{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}"><x14:dataValidations count="1"><x14:dataValidation type="list"><x14:formula1><xm:f>Other!A1:A3</xm:f></x14:formula1><xm:sqref>B2</xm:sqref></x14:dataValidation></x14:dataValidations></ext></extLst>'
const sheet = (rest = '') => `<worksheet><sheetData/>${rest}</worksheet>`
const area = { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 }
const rule = { ranges: [area], rule: { type: 'list', formula1: '=Other!$A$1:$A$3', uid: 'u' } }

describe('parts our reader does not show yet', () => {
  it('refuses to replace rules it could not show, and keeps them when rules are added', () => {
    expect(() => applyDvRules(sheet(X14), [rule], unreadRules(sheet(X14), {}))).toThrow(DvEditError)
    const added = applyDvRules(sheet(X14), [rule], unreadRules(sheet(X14), { append: true }))
    expect(added.match(/<x14:dataValidation /g)).toHaveLength(1)
    expect(added).toContain('<formula1>Other!$A$1:$A$3</formula1>')
  })

  it('writes a rule that names another sheet in the form the reader shows', () => {
    const xml = applyDvRules(sheet(), [rule], unreadRules(sheet(), {}))
    expect(xml).toContain('<formula1>Other!$A$1:$A$3</formula1>')
    expect(xml).not.toContain('x14:')
  })

  it('refuses a data bar moved to other cells, whose extended settings would stay behind', () => {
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
    const plain = applyCfRules(sheet(), [at(2)], dxfs)
    const extended = plain.replace(
      '</cfRule>',
      '<extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}"><x14:id>{1}</x14:id></ext></extLst></cfRule>',
    )
    expect(applyCfRules(extended, [at(2)], dxfs)).toBe(extended)
    expect(() => applyCfRules(extended, [at(3)], dxfs)).toThrow(CfEditError)
    expect(applyCfRules(extended, [], dxfs)).not.toContain('cfRule')
  })

  it("knows a thread's mirror text by its notice, in any language, edited or not", () => {
    const mirror = { author: 'tc={1}', text: '[Kommentarthread]\n\nHinweis\n\nComment:\n    Hallo' }
    expect(handsMirrorBack(mirror.text + ' mehr', mirror)).toBe(true)
    expect(handsMirrorBack('Hallo mehr', mirror)).toBe(false)
    expect(handsMirrorBack('A note\nB', { author: 'Ann', text: 'A note\nC' })).toBe(false)
  })
})
