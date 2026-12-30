// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Icon sets and thresholds.
import { describe, expect, it } from 'vitest'
import {
  cfScaleRule,
  defaultIconThresholds,
  iconSetConfigs,
  type CfScaleInput,
} from '../src/cf-scale-rules'
import {
  cfThresholdProblem,
  expandToPrimitiveOps,
  workbookOperationSchema,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import type { DxfSink } from '@gladoffice/xlsx-gateway/gateway/xlsx-cf'
import { applyCfRules } from '@gladoffice/xlsx-gateway/glad/cf-rules'

const SHEET = '<worksheet><sheetData/></worksheet>'
const dxfs: DxfSink = { internDxf: () => 0 }
const RANGE = { startRow: 1, endRow: 9, startColumn: 1, endColumn: 1 }

function save(rule: CfScaleInput): string {
  const xml = applyCfRules(
    SHEET,
    [{ ranges: [RANGE], stopIfTrue: false, rule: cfScaleRule(rule) }],
    dxfs,
  )
  return /<cfRule[\s\S]*<\/cfRule>/.exec(xml)![0]
}

describe('icon sets and thresholds', () => {
  it('an icon set saves with Excel default thresholds', () => {
    expect(defaultIconThresholds('3Arrows').map((t) => t.value)).toEqual([33, 67])
    expect(defaultIconThresholds('5Rating').map((t) => t.value)).toEqual([20, 40, 60, 80])
    expect(save({ kind: 'iconSet', icons: '3Arrows' })).toBe(
      '<cfRule type="iconSet" priority="1"><iconSet iconSet="3Arrows">' +
        '<cfvo type="percent" val="0"/><cfvo type="percent" val="33"/><cfvo type="percent" val="67"/>' +
        '</iconSet></cfRule>',
    )
  })

  it('an icon set saves its thresholds, gte, reverse and showValue', () => {
    expect(
      save({
        kind: 'iconSet',
        icons: '4Rating',
        thresholds: [
          { type: 'num', value: 10 },
          { type: 'percentile', value: 50, gte: false },
          { type: 'formula', value: '=$D$1' },
        ],
        reverse: true,
        showValue: false,
      }),
    ).toBe(
      '<cfRule type="iconSet" priority="1"><iconSet iconSet="4Rating" showValue="0" reverse="1">' +
        '<cfvo type="percent" val="0"/><cfvo type="num" val="10"/>' +
        '<cfvo type="percentile" val="50" gte="0"/><cfvo type="formula" val="$D$1"/>' +
        '</iconSet></cfRule>',
    )
  })

  it('the file reader and the op build the same icon chain', () => {
    for (const icons of ['3TrafficLights1', '5Rating']) {
      for (const reverse of [false, true]) {
        const op = cfScaleRule({ kind: 'iconSet', icons, reverse }) as { config: unknown }
        const read = iconSetConfigs(
          icons,
          [
            { value: { type: 'min' } },
            ...defaultIconThresholds(icons).map((t) => ({
              value: { type: t.type, value: Number(t.value) },
            })),
          ],
          reverse,
        )
        expect(op.config).toEqual(read)
      }
    }
  })

  it('color scale and data bar thresholds save type and value', () => {
    expect(
      save({
        kind: 'colorScale',
        minColor: '#F8696B',
        midColor: '#FFEB84',
        maxColor: '#63BE7B',
        min: { type: 'num', value: 0 },
        mid: { type: 'percent', value: 40 },
        max: { type: 'formula', value: '=MAX($B$2:$B$10)' },
      }),
    ).toContain(
      '<cfvo type="num" val="0"/><cfvo type="percent" val="40"/><cfvo type="formula" val="MAX($B$2:$B$10)"/>',
    )
    expect(
      save({
        kind: 'dataBar',
        min: { type: 'percentile', value: 10 },
        max: { type: 'num', value: 500 },
      }),
    ).toContain('<cfvo type="percentile" val="10"/><cfvo type="num" val="500"/>')
    expect(save({ kind: 'colorScale', minColor: '#FFFFFF', maxColor: '#000000' })).toContain(
      '<cfvo type="min"/><cfvo type="max"/>',
    )
  })

  it('thresholds are checked per slot', () => {
    expect(cfThresholdProblem({ type: 'min' }, 'min')).toBeNull()
    expect(cfThresholdProblem({ type: 'min' }, 'max')).toMatch(/only fits/)
    expect(cfThresholdProblem({ type: 'max' }, 'icon')).toMatch(/only fits/)
    expect(cfThresholdProblem({ type: 'percent', value: 120 }, 'mid')).toMatch(/0 to 100/)
    expect(cfThresholdProblem({ type: 'num' }, 'min')).toMatch(/numeric/)
    expect(cfThresholdProblem({ type: 'formula', value: 'A1' }, 'max')).toMatch(/starting with =/)
  })

  it('add_conditional_format refuses thresholds that do not fit', () => {
    const op = (rule: unknown) => () =>
      expandToPrimitiveOps([
        workbookOperationSchema.parse({
          op: 'add_conditional_format',
          sheetId: 's',
          range: 'B2:B9',
          rule,
        }),
      ])
    expect(
      op({ kind: 'iconSet', icons: '3Arrows', thresholds: [{ type: 'percent', value: 50 }] }),
    ).toThrow()
    expect(
      op({
        kind: 'iconSet',
        icons: '4Arrows',
        thresholds: [
          { type: 'num', value: 1 },
          { type: 'num', value: 2 },
        ],
      }),
    ).toThrow(/needs 3 thresholds/)
    expect(
      op({
        kind: 'colorScale',
        minColor: '#FFFFFF',
        maxColor: '#000000',
        mid: { type: 'percent', value: 50 },
      }),
    ).toThrow(/mid needs midColor/)
    expect(op({ kind: 'dataBar', max: { type: 'min' } })).toThrow(/only fits/)
    expect(op({ kind: 'iconSet', icons: '3Stars' })).toThrow()
    expect(
      op({
        kind: 'iconSet',
        icons: '3Arrows',
        thresholds: [
          { type: 'num', value: 1 },
          { type: 'num', value: 2 },
        ],
      }),
    ).not.toThrow()
  })
})
