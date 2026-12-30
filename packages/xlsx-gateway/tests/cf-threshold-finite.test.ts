// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import { CfEditError, type DxfSink } from '../src/gateway/xlsx-cf'
import { applyCfRules } from '../src/glad/cf-rules'

const SHEET = '<worksheet><sheetData/></worksheet>'

const dxfs: DxfSink = { internDxf: () => 0 }

function colorScale(stopValue: unknown): string {
  return applyCfRules(
    SHEET,
    [
      {
        ranges: [{ startRow: 0, endRow: 4, startColumn: 0, endColumn: 0 }],
        stopIfTrue: false,
        rule: {
          type: 'colorScale',
          config: [
            { index: 0, value: { type: 'min' } },
            { index: 1, value: { type: 'num', value: stopValue } },
          ],
        },
      },
    ],
    dxfs,
  )
}

describe('CF threshold finiteness', () => {
  it('rejects a non-numeric threshold instead of writing val="NaN"', () => {
    expect(() => colorScale('abc')).toThrow(CfEditError)
    expect(() => colorScale('abc')).toThrow(/finite/)
    expect(() => colorScale(Number.NaN)).toThrow(CfEditError)
    expect(() => colorScale(Number.POSITIVE_INFINITY)).toThrow(CfEditError)
  })

  it('never emits val="NaN" or val="Infinity" for any rejected threshold', () => {
    for (const bad of ['abc', Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      let xml = ''
      try {
        xml = colorScale(bad)
      } catch {
        // throwing is the expected outcome; nothing was written
      }
      expect(xml).not.toContain('val="NaN"')
      expect(xml).not.toContain('val="Infinity"')
      expect(xml).not.toContain('val="-Infinity"')
    }
  })

  it('still writes a finite threshold', () => {
    const xml = colorScale(75)
    expect(xml).toContain('<cfvo type="num" val="75"/>')
    expect(xml).toContain('<cfvo type="min"/>')
  })

  // Excel stores a formula threshold without "=" (ECMA-376 Part 1, 18.3.1.11 cfvo, e.g.
  // <cfvo type="formula" val="$A$1"/>); the editor's model keeps it "="-prefixed, and a file
  // written by an older GladOffice may carry the "=": both save as Excel writes it.
  it('writes a formula threshold as Excel does, without the leading =', () => {
    const save = (value: string) =>
      applyCfRules(
        SHEET,
        [
          {
            ranges: [{ startRow: 0, endRow: 4, startColumn: 0, endColumn: 0 }],
            stopIfTrue: false,
            rule: {
              type: 'colorScale',
              config: [
                { index: 0, value: { type: 'formula', value } },
                { index: 1, value: { type: 'max' } },
              ],
            },
          },
        ],
        dxfs,
      )
    expect(save('=A1*2')).toContain('<cfvo type="formula" val="A1*2"/>')
    expect(save('$A$1')).toContain('<cfvo type="formula" val="$A$1"/>')
    expect(save('="x"&A1')).toContain('<cfvo type="formula" val="&quot;x&quot;&amp;A1"/>')
  })
})
