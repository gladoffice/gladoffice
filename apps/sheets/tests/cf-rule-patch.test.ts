// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it, vi } from 'vitest'
import { BorderStyleTypes } from '@univerjs/core'
import {
  ConditionalFormattingService,
  UniverSheetsConditionalFormattingPlugin,
} from '@univerjs/preset-sheets-conditional-formatting'
import { FConditionalFormattingBuilder } from '@univerjs/sheets-conditional-formatting/facade'
import {
  buildConditionalRule,
  patchBuiltHighlightRule,
  type BuiltHighlightRule,
} from '../src/renderer/univer-sync'
import type { WorkbookCellStyle } from '../src/shared/desktop-api'
import { workbookFixture } from './shared-agent-fixture'

type CfRule = Parameters<typeof buildConditionalRule>[2]

const worksheet = {
  newConditionalFormattingRule: () => new FConditionalFormattingBuilder(),
} as unknown as Parameters<typeof buildConditionalRule>[0]

function cfRule(overrides: Partial<CfRule>): CfRule {
  return {
    ranges: [{ startRow: 0, startColumn: 0, endRow: 3, endColumn: 0 }],
    ruleType: 'cellIs',
    formulas: [],
    priority: 1,
    percent: false,
    bottom: false,
    cfvos: [],
    colors: [],
    iconReverse: false,
    showValue: true,
    ...overrides,
  }
}

function dxf(overrides: Partial<WorkbookCellStyle>): WorkbookCellStyle {
  return {
    bold: false,
    italic: false,
    underline: false,
    strikethrough: false,
    wrapText: false,
    diagonalUp: false,
    diagonalDown: false,
    ...overrides,
  }
}

describe('patchBuiltHighlightRule', () => {
  it('re-targets the placeholder text condition to containsErrors', () => {
    const target: BuiltHighlightRule = {
      operator: 'containsText',
      value: '',
      style: { bg: { rgb: '#FF0000' } },
    }
    patchBuiltHighlightRule(target, 'containsErrors', dxf({ fillColor: '#FF0000' }))
    expect(target.operator).toBe('containsErrors')
    expect('value' in target).toBe(false)
    expect(target.style).toMatchObject({ bg: { rgb: '#FF0000' } })
  })

  it('re-targets to notContainsErrors', () => {
    const target: BuiltHighlightRule = { operator: 'containsText', value: '' }
    patchBuiltHighlightRule(target, 'notContainsErrors', undefined)
    expect(target.operator).toBe('notContainsErrors')
    expect('value' in target).toBe(false)
  })

  it('leaves other rule types untouched', () => {
    const target: BuiltHighlightRule = { operator: 'containsText', value: 'apple' }
    patchBuiltHighlightRule(target, 'containsText', undefined)
    expect(target).toEqual({ operator: 'containsText', value: 'apple' })
  })

  it('injects dxf borders onto the built style', () => {
    const target: BuiltHighlightRule = {}
    patchBuiltHighlightRule(
      target,
      'cellIs',
      dxf({
        fontColor: '#008000',
        borderTop: { style: 'thin', color: '#008000' },
        borderBottom: { style: 'medium' },
      }),
    )
    expect(target.style?.bd).toEqual({
      t: { s: BorderStyleTypes.THIN, cl: { rgb: '#008000' } },
      b: { s: BorderStyleTypes.MEDIUM, cl: { rgb: '#000000' } },
    })
  })

  it('merges borders and number format without dropping builder style keys', () => {
    const target: BuiltHighlightRule = { style: { bg: { rgb: '#FFFF00' } } }
    patchBuiltHighlightRule(
      target,
      'expression',
      dxf({ numberFormat: '0.00%', borderLeft: { style: 'dashed', color: '#0000FF' } }),
    )
    expect(target.style).toMatchObject({
      bg: { rgb: '#FFFF00' },
      n: { pattern: '0.00%' },
      bd: { l: { s: BorderStyleTypes.DASHED, cl: { rgb: '#0000FF' } } },
    })
  })

  it('does not create a style for a border-free dxf', () => {
    const target: BuiltHighlightRule = {}
    patchBuiltHighlightRule(target, 'cellIs', dxf({ fillColor: '#FF0000' }))
    expect(target.style).toBeUndefined()
  })
})

describe('buildConditionalRule', () => {
  it('a date rule over many cells is the grid’s own, which needs no formula for each', () => {
    const built = (rows: number, operator?: string) =>
      buildConditionalRule(
        worksheet,
        [],
        cfRule({
          ranges: [{ startRow: 0, startColumn: 0, endRow: rows - 1, endColumn: 0 }],
          ruleType: 'timePeriod',
          formulas: ['FLOOR(A1,1)=TODAY()'],
          ...(operator && { operator }),
        }),
      )?.rule
    expect(built(20_001, 'today')).toMatchObject({ subType: 'timePeriod', operator: 'today' })
    expect(built(20_000, 'today')).toMatchObject({ value: '=FLOOR(A1,1)=TODAY()' })
    expect(built(20_001)).toMatchObject({ value: '=FLOOR(A1,1)=TODAY()' })
  })

  it('highlights the same above-average and below-standard-deviation cells as Excel', async () => {
    const book = workbookFixture(true, false, undefined, (univer) =>
      univer.registerPlugin(UniverSheetsConditionalFormattingPlugin),
    )
    try {
      const sheet = book.workbook.getSheetBySheetId('data')!
      // Cached E/F values from 13-cf-cell-rules.xlsx; Excel's PDF borders six
      // English scores and fills only F3/F4 pink (population deviation).
      const english = [64, 62, 70, 52, 81, 68, 57, 82, 97, 51, 89, 67, 82, 40, 58]
      const averages = [
        65.5, 53.75, 61.75, 75.5, 82.75, 68, 72.75, 71.5, 75.75, 64, 75.5, 77.25, 72, 66.25, 63.75,
      ]
      sheet.getRange('E2:F16').setValues(english.map((value, index) => [value, averages[index]!]))
      for (const [column, attributes, style] of [
        [4, {}, dxf({ bold: true, borderTop: { style: 'thin', color: '#000000' } })],
        [5, { aboveAverage: false, stdDev: 1 }, dxf({ fillColor: '#FFC7CE' })],
      ] as const) {
        const built = buildConditionalRule(
          sheet,
          [style],
          cfRule({
            ruleType: 'aboveAverage',
            dxfIndex: 0,
            ranges: [{ startRow: 1, endRow: 15, startColumn: column, endColumn: column }],
            ...attributes,
          }),
        )
        expect(built).not.toBeNull()
        sheet.addConditionalFormattingRule(built!)
      }
      const service = book.runtime.univer.__getInjector().get(ConditionalFormattingService)
      const painted = (column: number) =>
        english.flatMap((_, index) => {
          const style = service.composeStyle(
            book.workbook.getId(),
            'data',
            index + 1,
            column,
          )?.style
          return style && Object.keys(style).length > 0 ? [index + 2] : []
        })
      await vi.waitFor(
        () => {
          expect(painted(4)).toEqual([4, 6, 9, 10, 12, 14])
          expect(painted(5)).toEqual([3, 4])
        },
        { timeout: 10_000 },
      )
      expect(service.composeStyle(book.workbook.getId(), 'data', 3, 4)?.style).toMatchObject({
        bl: 1,
        bd: { t: { s: BorderStyleTypes.THIN, cl: { rgb: '#000000' } } },
      })
    } finally {
      book.dispose()
    }
  })

  it('builds notContainsErrors as a text rule with the error operator and dxf fill', () => {
    const built = buildConditionalRule(
      worksheet,
      [dxf({ fillColor: '#FF0000' })],
      cfRule({ ruleType: 'notContainsErrors', dxfIndex: 0, formulas: ['NOT(ISERROR(A1))'] }),
    )
    expect(built?.rule).toMatchObject({
      type: 'highlightCell',
      subType: 'text',
      operator: 'notContainsErrors',
    })
    expect((built!.rule as { value?: string }).value).toBeUndefined()
    expect((built!.rule as BuiltHighlightRule).style?.bg).toBeTruthy()
    expect(built?.ranges).toEqual([{ startRow: 0, startColumn: 0, endRow: 3, endColumn: 0 }])
  })

  it('builds containsErrors', () => {
    const built = buildConditionalRule(
      worksheet,
      [],
      cfRule({ ruleType: 'containsErrors', formulas: ['ISERROR(A1)'] }),
    )
    expect(built?.rule).toMatchObject({ subType: 'text', operator: 'containsErrors' })
  })

  it('builds containsText as a formula rule so matching is case-insensitive (prod_048)', () => {
    // The rule text is "Short" but the cell holds "SHORT": Excel matches
    // (SEARCH semantics), Univer's native text condition (indexOf) does not.
    // The formula is synthesized against the sorted anchor, never taken from
    // the file (whose formula is anchored to its first sqref cell instead).
    const built = buildConditionalRule(
      worksheet,
      [dxf({ fillColor: '#FF0000' })],
      cfRule({
        ruleType: 'containsText',
        text: 'Short',
        dxfIndex: 0,
        formulas: ['NOT(ISERROR(SEARCH("Short",D3)))'],
      }),
    )
    expect(built?.rule).toMatchObject({
      subType: 'formula',
      value: '=NOT(ISERROR(SEARCH("Short",A1)))',
    })
  })

  it('synthesizes the formula when the file rule carries none', () => {
    const built = buildConditionalRule(
      worksheet,
      [],
      cfRule({ ruleType: 'endsWith', text: 'x"y', formulas: [] }),
    )
    expect(built?.rule).toMatchObject({
      subType: 'formula',
      value: '=RIGHT(A1,LEN("x""y"))="x""y"',
    })
  })

  it('keeps the native text condition for over-budget ranges', () => {
    const built = buildConditionalRule(
      worksheet,
      [],
      cfRule({
        ruleType: 'containsText',
        text: 'Short',
        formulas: ['NOT(ISERROR(SEARCH("Short",A1)))'],
        ranges: [{ startRow: 0, startColumn: 0, endRow: 99_999, endColumn: 4 }],
      }),
    )
    expect(built?.rule).toMatchObject({ subType: 'text', operator: 'containsText' })
  })

  it('carries cfRule/@stopIfTrue onto the built rule', () => {
    const built = buildConditionalRule(
      worksheet,
      [],
      cfRule({ ruleType: 'containsText', text: 'x', formulas: [], stopIfTrue: true }),
    )
    expect((built as { stopIfTrue?: boolean }).stopIfTrue).toBe(true)
    const without = buildConditionalRule(
      worksheet,
      [],
      cfRule({ ruleType: 'containsText', text: 'x', formulas: [] }),
    )
    expect((without as { stopIfTrue?: boolean }).stopIfTrue).toBe(false)
  })

  it('installs cellIs equal with a quoted text operand as a formula rule', () => {
    // Univer's native text rule is a strict ===; the formula `=` folds case
    // like Excel, so "A" highlights a cell holding "a".
    const built = buildConditionalRule(
      worksheet,
      [dxf({ fillColor: '#FF7F7F', bold: true })],
      cfRule({
        ruleType: 'cellIs',
        operator: 'equal',
        dxfIndex: 0,
        formulas: ['"A"'],
        ranges: [{ startRow: 2, startColumn: 3, endRow: 7, endColumn: 5 }],
      }),
    )
    expect(built?.rule).toMatchObject({ subType: 'formula', value: '=D3="A"' })
    expect((built!.rule as BuiltHighlightRule).style).toMatchObject({
      bg: { rgb: 'rgb(255,127,127)' },
      bl: 1,
    })
  })

  it('escapes wildcard characters in the cellIs text operand', () => {
    const built = buildConditionalRule(
      worksheet,
      [],
      cfRule({ ruleType: 'cellIs', operator: 'equal', formulas: ['"N/A*?"'] }),
    )
    expect(built?.rule).toMatchObject({ subType: 'formula', value: '=A1="N/A~*~?"' })
  })

  it('keeps the native text equality for over-budget cellIs ranges', () => {
    const built = buildConditionalRule(
      worksheet,
      [],
      cfRule({
        ruleType: 'cellIs',
        operator: 'equal',
        formulas: ['"A"'],
        ranges: [{ startRow: 0, startColumn: 0, endRow: 99_999, endColumn: 4 }],
      }),
    )
    expect(built?.rule).toMatchObject({ subType: 'text', operator: 'equal', value: 'A' })
  })

  it('carries a dxf border onto the built cellIs rule style', () => {
    const built = buildConditionalRule(
      worksheet,
      [dxf({ bold: true, borderTop: { style: 'thin', color: '#92D050' } })],
      cfRule({ ruleType: 'cellIs', operator: 'equal', dxfIndex: 0, formulas: ['1'] }),
    )
    expect(built?.rule).toMatchObject({ subType: 'number', operator: 'equal' })
    const style = (built!.rule as BuiltHighlightRule).style
    expect(style?.bd).toEqual({ t: { s: BorderStyleTypes.THIN, cl: { rgb: '#92D050' } } })
    expect(style?.bl).toBe(1)
  })
})
