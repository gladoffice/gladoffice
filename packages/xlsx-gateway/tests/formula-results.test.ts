// SPDX-License-Identifier: Apache-2.0
// Formula results in the saved file (docs/spec/editors/spreadsheet.md): a changed save
// leaves every formula without a cached value and asks for a full calculation on open.
import { describe, expect, it } from 'vitest'
import { formulaResultsRemoved, withoutFormulaResults } from '../src/gateway/formula-results'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const STRICT = 'http://purl.oclc.org/ooxml/spreadsheetml/main'
const sheet = (rows: string, ns = MAIN, prefix = '') =>
  `<${prefix}worksheet xmlns${prefix ? `:${prefix.slice(0, -1)}` : ''}="${ns}"><${prefix}sheetData>${rows}</${prefix}sheetData></${prefix}worksheet>`

describe('withoutFormulaResults', () => {
  it("a changed save strips every formula's value and type, shared followers included", () => {
    const xml = sheet(
      `<row r="1"><c r="A1"><v>5</v></c><c r='B1' t='str' s="2"><f>IF(A1,"y","n")</f><v>y</v></c>` +
        `<c r="C1"><f t="shared" si="0" ref="C1:C2">A1*2</f><v>10</v></c></row>` +
        `<row r="2"><c r="C2"><f t="shared" si="0"/><v>0</v></c><c r="D2" t="e"><f>1/0</f><v>#DIV/0!</v></c></row>`,
    )
    expect(withoutFormulaResults(xml)).toBe(
      sheet(
        `<row r="1"><c r="A1"><v>5</v></c><c r='B1' s="2"><f>IF(A1,"y","n")</f></c>` +
          `<c r="C1"><f t="shared" si="0" ref="C1:C2">A1*2</f></c></row>` +
          `<row r="2"><c r="C2"><f t="shared" si="0"/></c><c r="D2"><f>1/0</f></c></row>`,
      ),
    )
  })

  it('the cells of an array or data-table range lose their values too', () => {
    const xml = sheet(
      `<row r="2"><c r="M2" cm="1"><f t="arr&#97;y" ref="M2:M3">SEQUENCE(2)</f><v>1</v></c>` +
        `<c r="N2"><f t='dataTable' ref='N2:O3' dt2D="1" r1="A1" r2="B1"/><v>4</v></c><c r="O2" t="s"><v>3</v></c><c r="P2"><v>9</v></c></row>` +
        `<row r="3"><c r="M3"><v>2</v></c><c r="N3" t="inlineStr"><is><t>x</t></is></c><c r="O3"><v>6</v></c></row>` +
        `<row r="4"><c r="M4"><v>7</v></c></row>`,
    )
    expect(withoutFormulaResults(xml)).toBe(
      sheet(
        `<row r="2"><c r="M2" cm="1"><f t="arr&#97;y" ref="M2:M3">SEQUENCE(2)</f></c>` +
          `<c r="N2"><f t='dataTable' ref='N2:O3' dt2D="1" r1="A1" r2="B1"/></c><c r="O2"></c><c r="P2"><v>9</v></c></row>` +
          `<row r="3"><c r="M3"></c><c r="N3"></c><c r="O3"></c></row>` +
          `<row r="4"><c r="M4"><v>7</v></c></row>`,
      ),
    )
  })

  it('values in comments, CDATA and other namespaces are not cells', () => {
    const xml = sheet(
      `<row r="1"><c r="A1"><f>1+1</f><!-- <v>2</v> --><v>2</v><extLst><x:c xmlns:x="urn:other"><f>1</f><v>3</v></x:c></extLst></c></row>`,
    )
    expect(withoutFormulaResults(xml)).toBe(
      sheet(
        `<row r="1"><c r="A1"><f>1+1</f><!-- <v>2</v> --><extLst><x:c xmlns:x="urn:other"><f>1</f><v>3</v></x:c></extLst></c></row>`,
      ),
    )
  })

  it('a strict-namespace worksheet loses its formula values the same way', () => {
    const xml = sheet(
      `<x:row r="1"><x:c r="A1"><x:f>1+1</x:f><x:v>2</x:v></x:c></x:row>`,
      STRICT,
      'x:',
    )
    expect(withoutFormulaResults(xml)).toBe(
      sheet(`<x:row r="1"><x:c r="A1"><x:f>1+1</x:f></x:c></x:row>`, STRICT, 'x:'),
    )
  })

  it('a cell without an r attribute is placed by its position in the row', () => {
    // B5 holds a dynamic array over B5:B6; the unnamed cells after it are C5, then B6
    const xml = sheet(
      `<row r="5"><c r="B5"><f t="array" ref="B5:B6">SEQUENCE(2)</f><v>1</v></c><c><v>8</v></c></row>` +
        `<row><c r="A6"><v>0</v></c><c><v>2</v></c></row>`,
    )
    expect(withoutFormulaResults(xml)).toBe(
      sheet(
        `<row r="5"><c r="B5"><f t="array" ref="B5:B6">SEQUENCE(2)</f></c><c><v>8</v></c></row>` +
          `<row><c r="A6"><v>0</v></c><c></c></row>`,
      ),
    )
  })

  it('markup the reader cannot read is left unchanged and reported', async () => {
    expect(withoutFormulaResults(sheet('<row r="1"><c r="A1"><f>1</f><v>1</v></row>'))).toBeNull()
    const parts = new Map([
      [
        '_rels/.rels',
        `<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      ],
      [
        'xl/_rels/workbook.xml.rels',
        `<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet2.xml"/></Relationships>`,
      ],
      ['xl/workbook.xml', `<workbook xmlns="${MAIN}"><sheets/></workbook>`],
      ['xl/worksheets/sheet1.xml', sheet('<row r="1"><c r="A1"><f>1</f><v>1</v></c></row>')],
      ['xl/worksheets/sheet2.xml', sheet('<row r="1"><c r="A1"><f>1</f><v>1</v></row>')],
    ])
    const source = {
      has: async (path: string) => parts.has(path),
      readText: async (path: string) => parts.get(path)!,
    }
    const { replaced, unreadable } = await formulaResultsRemoved(source)
    expect(unreadable).toEqual(['xl/worksheets/sheet2.xml'])
    expect(replaced.get('xl/worksheets/sheet1.xml')).toBe(
      sheet('<row r="1"><c r="A1"><f>1</f></c></row>'),
    )
    expect(replaced.get('xl/workbook.xml')).toContain('fullCalcOnLoad="1"')
  })
})
