// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'

import { applyStructuralOps, type StructuralOp } from '../src/gateway/xlsx-structure'

const SHEET = 'Data'

function worksheet(trailing: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <dimension ref="A1:B2"/>
  <sheetData>
    <row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>2</v></c></row>
    <row r="2"><c r="A2"><v>3</v></c><c r="B2"><v>4</v></c></row>
  </sheetData>
${trailing}
</worksheet>`
}

const PAIRED_DV =
  '<dataValidations count="2">' +
  '<dataValidation type="list" sqref="A1" operator="equal"/>' +
  '<dataValidation type="list" sqref="B1:B2"><formula1>"x,y"</formula1></dataValidation>' +
  '</dataValidations>'

const PAIRED_CF =
  '<conditionalFormatting sqref="A1"/>' +
  '<conditionalFormatting sqref="B1:B2">' +
  '<cfRule type="cellIs" priority="1" operator="greaterThan"><formula>0</formula></cfRule>' +
  '</conditionalFormatting>'

function replay(trailing: string, ops: readonly StructuralOp[]): string {
  return applyStructuralOps(worksheet(trailing), ops, SHEET)
}

const INSERT_COLUMN: StructuralOp[] = [{ kind: 'insert-cols', index: 0, count: 1 }]
const REMOVE_COLUMN: StructuralOp[] = [{ kind: 'remove-cols', index: 0, count: 1 }]

describe('ranged feature replay with adjacent self-closing and paired elements', () => {
  it('shifts both data validations when a column is inserted', () => {
    const xml = replay(PAIRED_DV, INSERT_COLUMN)
    expect(xml).toContain('<dataValidation type="list" sqref="B1" operator="equal"/>')
    expect(xml).toContain('<dataValidation type="list" sqref="C1:C2">')
    expect(xml).toContain('<dataValidations count="2">')
  })

  it('keeps the paired data validation when the leading one is deleted', () => {
    const xml = replay(PAIRED_DV, REMOVE_COLUMN)
    expect(xml).not.toContain('sqref="A1"')
    expect(xml).toContain('<dataValidation type="list" sqref="A1:A2">')
    expect(xml).toContain('<dataValidations count="1">')
  })

  it('shifts both conditional formats when a column is inserted', () => {
    const xml = replay(PAIRED_CF, INSERT_COLUMN)
    expect(xml).toContain('<conditionalFormatting sqref="B1"/>')
    expect(xml).toContain('<conditionalFormatting sqref="C1:C2">')
  })
})

describe('a rule some of whose cells come to read differently', () => {
  // each of A5:A8 is compared with the cell above it: next to the line it reads another one
  const ABOVE = 'A4&lt;&gt;A5'
  const REMOVE_ROW: StructuralOp[] = [{ kind: 'remove-rows', index: 5, count: 1 }]
  const found = (xml: string, pattern: RegExp) => [...xml.matchAll(pattern)].map(([full]) => full)

  it('is split alone, and the others of its block stay whole', () => {
    const xml = replay(
      '<conditionalFormatting sqref="A5:A8">' +
        `<cfRule type="expression" dxfId="3" priority="1"><formula>${ABOVE}</formula></cfRule>` +
        '<cfRule type="cellIs" dxfId="4" priority="2" operator="greaterThan"><formula>7</formula></cfRule>' +
        '</conditionalFormatting>',
      REMOVE_ROW,
    )
    expect(found(xml, /<conditionalFormatting[\s\S]*?<\/conditionalFormatting>/g)).toEqual([
      '<conditionalFormatting sqref="A5 A7"><cfRule type="expression" dxfId="3" priority="1">' +
        `<formula>${ABOVE}</formula></cfRule></conditionalFormatting>`,
      '<conditionalFormatting sqref="A6"><cfRule type="expression" dxfId="3" priority="1">' +
        '<formula>#REF!&lt;&gt;A6</formula></cfRule></conditionalFormatting>',
      '<conditionalFormatting sqref="A5:A7"><cfRule type="cellIs" dxfId="4" priority="2" ' +
        'operator="greaterThan"><formula>7</formula></cfRule></conditionalFormatting>',
    ])
  })

  it('is split in the extension list too, which counts its parts', () => {
    const xml = replay(
      '<extLst><ext uri="{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}" xmlns:x14="x14">' +
        '<x14:dataValidations xmlns:xm="xm" count="2">' +
        '<x14:dataValidation type="custom" xr:uid="{1}"><x14:formula1>' +
        `<xm:f>${ABOVE}</xm:f></x14:formula1><xm:sqref>A5:A8</xm:sqref></x14:dataValidation>` +
        '<x14:dataValidation type="custom" xr:uid="{2}"><x14:formula1>' +
        '<xm:f>Other!B1&gt;$B$8</xm:f></x14:formula1><xm:sqref>B1:B2</xm:sqref>' +
        '</x14:dataValidation></x14:dataValidations></ext></extLst>',
      REMOVE_ROW,
    )
    expect(xml).toContain('count="3"')
    expect(found(xml, /xr:uid="[^"]*"/g)).toEqual(['xr:uid="{1}"', 'xr:uid="{2}"'])
    expect(found(xml, /<xm:(f|sqref)>.*?<\/xm:\1>/g)).toEqual([
      `<xm:f>${ABOVE}</xm:f>`,
      '<xm:sqref>A5 A7</xm:sqref>',
      '<xm:f>#REF!&lt;&gt;A6</xm:f>',
      '<xm:sqref>A6</xm:sqref>',
      '<xm:f>Other!B1&gt;$B$7</xm:f>',
      '<xm:sqref>B1:B2</xm:sqref>',
    ])
  })
})
