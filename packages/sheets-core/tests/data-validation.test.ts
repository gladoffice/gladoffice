// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  dvRuleModel,
  dvRuleSummary,
  fileDvRuleModel,
  validationDate,
  serial1904,
} from '../src/data-validation'

describe('validationDate', () => {
  it('reads back what serial1904 writes, and leaves other text as it is', () => {
    for (const iso of ['1904-01-01', '2026-01-01', '2026-12-31 12:00:07', '9999-12-31'])
      expect(validationDate(serial1904(iso), true)).toBe(iso)
    for (const text of ['', ' ', '=B1', '2026-01-01', '-1', '1e9'])
      expect(validationDate(text, true)).toBe(text)
  })
})

describe('fileDvRuleModel', () => {
  it('reads a literal list "1,0" as the dropdown the file holds, with its messages', () => {
    const rule = {
      ranges: [{ startRow: 0, endRow: 4, startColumn: 0, endColumn: 0 }],
      ruleType: 'list',
      formulas: ['"1,0"'],
      allowBlank: true,
      suppressDropdown: false,
      showInputMessage: true,
      showErrorMessage: true,
      promptTitle: 'Done',
      prompt: '1 or 0',
    }
    const model = fileDvRuleModel(rule)!
    expect(model).toMatchObject({ type: 'list', formula1: '1,0', showDropDown: true })
    expect(dvRuleSummary(model)).toBe('list 1,0; input "Done": "1 or 0"')
  })

  it('says a list typed in the panel, live or as an older version saved it, by its choices', () => {
    expect(dvRuleSummary({ type: 'list', formula1: '["Pen","Ink"]', formula2: ',' })).toBe(
      'list Pen,Ink',
    )
    const file = fileDvRuleModel({
      ranges: [{ startRow: 0, endRow: 4, startColumn: 0, endColumn: 0 }],
      ruleType: 'list',
      formulas: ['"[""Pen"",""Ink""]"', '","'],
      allowBlank: true,
      suppressDropdown: false,
      showInputMessage: false,
      showErrorMessage: false,
    })!
    expect(dvRuleSummary(file)).toBe('list Pen,Ink')
  })

  it('reads a limit that is a cell or a formula as one, and a number as it is', () => {
    const limits = (ruleType: string, formulas: string[]) => {
      const { formula1, formula2 } = fileDvRuleModel({
        ranges: [{ startRow: 0, endRow: 4, startColumn: 0, endColumn: 0 }],
        ruleType,
        formulas,
        allowBlank: true,
        suppressDropdown: false,
        showInputMessage: false,
        showErrorMessage: true,
      })!
      return [formula1, formula2]
    }
    expect(limits('whole', ['1', '$C$1'])).toEqual(['1', '=$C$1'])
    expect(limits('date', ['46023', 'TODAY()'])).toEqual(['46023', '=TODAY()'])
    expect(limits('time', ['0.25', 'Hours!B2+1/24'])).toEqual(['0.25', '=Hours!B2+1/24'])
    expect(limits('textLength', ['-1', '=LEN(C1)'])).toEqual(['-1', '=LEN(C1)'])
    expect(limits('decimal', ['1.5E3'])).toEqual(['1.5E3', undefined])
  })
})

describe('dvRuleModel', () => {
  it('maps every kind of the Data Validation dialog to the Univer rule the save writes', () => {
    expect(dvRuleModel({ kind: 'number', integer: true, operator: 'lessThan', value: 5 })).toEqual({
      type: 'whole',
      operator: 'lessThan',
      formula1: '5',
      allowBlank: true,
      showErrorMessage: true,
      errorStyle: 1,
    })
    expect(
      dvRuleModel({ kind: 'textLength', operator: 'between', value: 2, value2: 10 }),
    ).toMatchObject({ type: 'textLength', operator: 'between', formula1: '2', formula2: '10' })
    expect(
      dvRuleModel({ kind: 'date', operator: 'greaterThanOrEqual', value: '2026-01-01' }),
    ).toMatchObject({ type: 'date', operator: 'greaterThanOrEqual', formula1: '2026-01-01' })
    expect(dvRuleModel({ kind: 'any', inputMessage: 'Type a code' })).toMatchObject({
      type: 'any',
      showInputMessage: true,
      prompt: 'Type a code',
    })
    expect(dvRuleModel({ kind: 'list', values: ['a', 'b'], showDropdown: false })).toMatchObject({
      type: 'list',
      formula1: 'a,b',
      showDropDown: false,
    })
  })

  it('carries ignore blank, the input message and the error alert', () => {
    expect(
      dvRuleModel({
        kind: 'checkbox',
        ignoreBlank: false,
        inputTitle: 'Done?',
        inputMessage: 'Tick when shipped',
        errorStyle: 'warning',
        errorTitle: 'Not a tick',
        errorMessage: 'Use the box',
      }),
    ).toEqual({
      type: 'checkbox',
      allowBlank: false,
      showErrorMessage: true,
      showInputMessage: true,
      promptTitle: 'Done?',
      prompt: 'Tick when shipped',
      errorStyle: 2,
      errorTitle: 'Not a tick',
      error: 'Use the box',
    })
    expect(
      dvRuleModel({ kind: 'formula', formula: '=A1>0', errorStyle: 'information' }),
    ).toMatchObject({
      errorStyle: 0,
    })
  })

  it("gives a 1904-dated workbook's dates in its own system", () => {
    // 2026-01-01 is 46023 from 1900 and 44561 from 1904
    expect(
      dvRuleModel(
        { kind: 'date', operator: 'between', value: '2026-01-01', value2: '2026-12-31' },
        true,
      ),
    ).toMatchObject({ formula1: '44561', formula2: '44925' })
    expect(
      dvRuleModel({ kind: 'dateBetween', start: '2026-01-01', end: '2026-12-31' }, true),
    ).toMatchObject({ formula1: '44561', formula2: '44925' })
    // a 1900 workbook keeps the ISO text the save writes as its serial
    expect(dvRuleModel({ kind: 'date', operator: 'equal', value: '2026-01-01' })).toMatchObject({
      formula1: '2026-01-01',
    })
  })
})
