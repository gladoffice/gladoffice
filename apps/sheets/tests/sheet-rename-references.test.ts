// SPDX-License-Identifier: Apache-2.0
// A rename reaches every place a workbook keeps a sheet reference, through the one
// sheet-reference reader (docs/spec/editors/spreadsheet.md, Engine).
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import { applyDvRules } from '@gladoffice/xlsx-gateway/gateway/xlsx-dv'
import { applyCellEditsToXlsx } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { renameSheetInFormula } from '@gladoffice/xlsx-gateway/gateway/xlsx-sheets'
import { renameSheetInLinkTarget } from '@gladoffice/xlsx-gateway/glad/sheet-references'
import { buildSatelliteSheetFixture } from './fixture-builder'
import { dropChain, replaceIn, reshaped } from './helpers/reshaped-fixture'

const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const CHART_TYPE = `${OFFICE}/chart`
const text = async (buffer: Buffer | Uint8Array, name: string) =>
  (await JSZip.loadAsync(buffer)).file(name)?.async('text')
/** Data renamed to Archive and a new tab takes the name Data */
const dataToArchive = {
  renames: [{ sheetName: 'Data', newName: 'Archive' }],
  additions: [{ name: 'Data' }],
  removals: [],
  order: ['Archive', 'Other', 'Data'],
}
/** the structure fixture (Data, Other) with `xml` before the end of Other's worksheet */
const otherWith = (xml: string, more: (parts: Map<string, string>) => void = () => {}) =>
  reshaped((parts) => {
    dropChain(parts)
    replaceIn(parts, 'xl/worksheets/sheet2.xml', '</worksheet>', `${xml}</worksheet>`)
    more(parts)
  })
const otherXml = async (buffer: Buffer) => (await text(buffer, 'xl/worksheets/sheet2.xml'))!

describe('the one sheet-reference reader', () => {
  it('renames either end of a 3-D span and the sheet of a sheet-scoped name', () => {
    expect(renameSheetInFormula('=SUM(January:March!B8)', 'January', 'Jan')).toBe(
      '=SUM(Jan:March!B8)',
    )
    expect(renameSheetInFormula("=SUM('Q 1:March'!B8)", 'march', 'Mar')).toBe("=SUM('Q 1:Mar'!B8)")
    expect(renameSheetInFormula('=January!TaxRate*2', 'January', 'Jan')).toBe('=Jan!TaxRate*2')
  })

  it('leaves string literals, structured references and other workbooks alone', () => {
    expect(
      renameSheetInFormula(
        '=[@Amount]*Data!$B$1&"Data!A1"+[1]Data!A1+\'[Book.xlsx]Data\'!A1+Table1[[#This Row],[Data]]',
        'Data',
        'Archive',
      ),
    ).toBe(
      '=[@Amount]*Archive!$B$1&"Data!A1"+[1]Data!A1+\'[Book.xlsx]Data\'!A1+Table1[[#This Row],[Data]]',
    )
  })

  it('a link target follows a rename unless it is a URL', () => {
    expect(renameSheetInLinkTarget('#Data!B2', 'Data', 'Archive')).toBe('#Archive!B2')
    expect(renameSheetInLinkTarget('https://example.com/Data!B2', 'Data', 'Archive')).toBe(
      'https://example.com/Data!B2',
    )
  })
})

describe('a rename reaches every formula location', () => {
  it('names with a double quote or an apostrophe never leave a temporary name behind', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      replaceIn(parts, 'xl/worksheets/sheet2.xml', '<v>1</v>', '<f>Data!A1+Other!B1</f><v>10</v>')
    })
    const saved = await applyCellEditsToXlsx(source, [], [], [], {
      renames: [
        { sheetName: 'Data', newName: 'June "Plan' },
        { sheetName: 'Other', newName: "O'Brien" },
      ],
      additions: [],
      removals: [],
      order: ['June "Plan', "O'Brien"],
    })
    const sheet = await otherXml(saved.buffer)
    expect(sheet).toContain(`<f>'June "Plan'!A1+'O''Brien'!B1</f>`)
    expect(sheet).not.toContain('rename?')
  })

  it('a row inserted after a rename shifts the local reference and not the other workbook', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      replaceIn(
        parts,
        'xl/worksheets/sheet2.xml',
        '<v>1</v>',
        '<f>Data!a2+[1]Archive!B2</f><v>10</v>',
      )
    })
    const saved = await applyCellEditsToXlsx(
      source,
      [],
      [{ sheetName: 'Archive', ops: [{ kind: 'insert-rows', index: 0, count: 1 }] }],
      [],
      {
        renames: [{ sheetName: 'Data', newName: 'Archive' }],
        additions: [],
        removals: [],
        order: ['Archive', 'Other'],
      },
    )
    expect(await otherXml(saved.buffer)).toContain('<f>Archive!a3+[1]Archive!B2</f>')
  })

  it('validation, formatting thresholds and sparklines in either schema follow a rename', async () => {
    const source = await otherWith(
      '<conditionalFormatting sqref="A1"><cfRule type="colorScale" priority="1"><colorScale>' +
        '<cfvo type="formula" val="Data!$A$1"/><cfvo type="max"/><color rgb="FFFF0000"/>' +
        '<color rgb="FF00FF00"/></colorScale></cfRule></conditionalFormatting>' +
        '<extLst><ext uri="{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}" ' +
        'xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">' +
        '<x14:dataValidations count="1" ' +
        'xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">' +
        '<x14:dataValidation type="list"><x14:formula1><xm:f>Data!$A$1:$A$2</xm:f>' +
        '</x14:formula1><xm:sqref>B1</xm:sqref></x14:dataValidation></x14:dataValidations>' +
        '</ext><ext uri="{05C60535-1F16-4fd2-B633-F4F36F0B64E0}" ' +
        'xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">' +
        '<x14:sparklineGroups xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">' +
        '<x14:sparklineGroup><x14:sparklines><x14:sparkline><xm:f>Data!A1:D1</xm:f>' +
        '<xm:sqref>E1</xm:sqref></x14:sparkline></x14:sparklines></x14:sparklineGroup>' +
        '</x14:sparklineGroups></ext></extLst>',
    )
    const sheet = await otherXml(
      (await applyCellEditsToXlsx(source, [], [], [], dataToArchive)).buffer,
    )
    expect(sheet).toContain('<cfvo type="formula" val="Archive!$A$1"/>')
    expect(sheet).toContain('<xm:f>Archive!$A$1:$A$2</xm:f>')
    expect(sheet).toContain('<xm:f>Archive!A1:D1</xm:f>')
    expect(sheet).not.toMatch(/Data!/)
  })

  it('a hyperlink into another file keeps its location', async () => {
    const source = await otherWith(
      '<hyperlinks><hyperlink ref="A1" r:id="rId1" location="Data!A1" ' +
        `xmlns:r="${OFFICE}"/><hyperlink ref="B1" location="Data!B1"/></hyperlinks>`,
      (parts) =>
        parts.set(
          'xl/worksheets/_rels/sheet2.xml.rels',
          '<?xml version="1.0" encoding="UTF-8"?>\n' +
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
            `<Relationship Id="rId1" Type="${OFFICE}/hyperlink" Target="other.xlsx" ` +
            'TargetMode="External"/></Relationships>',
        ),
    )
    const sheet = await otherXml(
      (await applyCellEditsToXlsx(source, [], [], [], dataToArchive)).buffer,
    )
    expect(sheet).toMatch(/<hyperlink ref="A1" r:id="rId1" location="Data!A1"/)
    expect(sheet).toContain('<hyperlink ref="B1" location="Archive!B1"/>')
  })

  it('a chart in the default namespace follows a rename', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      parts.set(
        'xl/drawings/_rels/drawing1.xml.rels',
        '<?xml version="1.0" encoding="UTF-8"?>\n' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          `<Relationship Id="rId1" Type="${CHART_TYPE}" Target="../charts/chart1.xml"/>` +
          '</Relationships>',
      )
      parts.set(
        'xl/charts/chart1.xml',
        '<?xml version="1.0" encoding="UTF-8"?>\n' +
          '<chartSpace xmlns="http://schemas.openxmlformats.org/drawingml/2006/chart">' +
          "<chart><plotArea><barChart><ser><val><numRef><f>'Data'!$A$1:$A$2</f></numRef>" +
          '</val></ser></barChart></plotArea></chart></chartSpace>',
      )
    })
    const saved = await applyCellEditsToXlsx(source, [], [], [], dataToArchive)
    expect(await text(saved.buffer, 'xl/charts/chart1.xml')).toContain('<f>Archive!$A$1:$A$2</f>')
  })

  it("a table's calculated column follows a rename", async () => {
    const source = await reshaped((parts) => {
      replaceIn(
        parts,
        'xl/tables/table1.xml',
        '<tableColumn id="1" name="Amt"/>',
        '<tableColumn id="1" name="Amt"><calculatedColumnFormula>[@Amt]*Keep!$B$1' +
          '</calculatedColumnFormula></tableColumn>',
      )
    }, buildSatelliteSheetFixture)
    const saved = await applyCellEditsToXlsx(source, [], [], [], {
      renames: [{ sheetName: 'Keep', newName: 'Rates' }],
      additions: [{ name: 'Keep' }],
      removals: [],
      order: ['Rates', 'Deco', 'Keep'],
    })
    expect(await text(saved.buffer, 'xl/tables/table1.xml')).toContain(
      '<calculatedColumnFormula>[@Amt]*Rates!$B$1</calculatedColumnFormula>',
    )
  })

  it('two tabs whose names differ only in letter case are refused', async () => {
    const source = await reshaped(dropChain)
    await expect(
      applyCellEditsToXlsx(source, [], [], [], {
        renames: [{ sheetName: 'Other', newName: 'DATA' }],
        additions: [],
        removals: [],
        order: ['Data', 'DATA'],
      }),
    ).rejects.toThrow(/same name/)
    await expect(
      applyCellEditsToXlsx(source, [], [], [], {
        renames: [],
        additions: [{ name: 'other' }],
        removals: [],
        order: ['Data', 'Other', 'other'],
      }),
    ).rejects.toThrow(/same name/)
  })
})

describe('formula text read as XML (Codex r8)', () => {
  /** the structure fixture with Other!A1 holding `<f>${body}</f>` as written */
  const otherFormula = (body: string) =>
    reshaped((parts) => {
      dropChain(parts)
      replaceIn(parts, 'xl/worksheets/sheet2.xml', '<v>1</v>', `<f>${body}</f><v>10</v>`)
    })

  it('character references in a formula are read and written back as text', async () => {
    const saved = await applyCellEditsToXlsx(
      await otherFormula('Data!A1&amp;"&#233;"'),
      [],
      [],
      [],
      dataToArchive,
    )
    expect(await otherXml(saved.buffer)).toContain('<f>Archive!A1&amp;"é"</f>')
  })

  it('a sheet name spelled with a character reference follows a rename', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      replaceIn(parts, 'xl/workbook.xml', 'name="Data"', 'name="Café"')
      replaceIn(parts, 'xl/worksheets/sheet2.xml', '<v>1</v>', "<f>'Caf&#233;'!A1</f><v>10</v>")
    })
    const saved = await applyCellEditsToXlsx(source, [], [], [], {
      renames: [{ sheetName: 'Café', newName: 'Menu' }],
      additions: [],
      removals: [],
      order: ['Menu', 'Other'],
    })
    expect(await otherXml(saved.buffer)).toContain('<f>Menu!A1</f>')
  })

  it('a CDATA sparkline source and single-quoted attributes follow a rename', async () => {
    const source = await otherWith(
      '<conditionalFormatting sqref="A1"><cfRule type="colorScale" priority="1"><colorScale>' +
        '<cfvo type=\'formula\' val=\'Data!$A$1\'/><cfvo type="max"/><color rgb="FFFF0000"/>' +
        '<color rgb="FF00FF00"/></colorScale></cfRule></conditionalFormatting>' +
        "<hyperlinks><hyperlink ref='B1' location='Data!A1'/></hyperlinks>" +
        '<extLst><ext uri="{05C60535-1F16-4fd2-B633-F4F36F0B64E0}" ' +
        'xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">' +
        '<x14:sparklineGroups xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">' +
        '<x14:sparklineGroup><x14:sparklines><x14:sparkline>' +
        '<xm:f><![CDATA[Data!A2:C2]]></xm:f><xm:sqref>E1</xm:sqref></x14:sparkline>' +
        '</x14:sparklines></x14:sparklineGroup></x14:sparklineGroups></ext></extLst>',
    )
    const sheet = await otherXml(
      (await applyCellEditsToXlsx(source, [], [], [], dataToArchive)).buffer,
    )
    expect(sheet).toContain('<xm:f>Archive!A2:C2</xm:f>')
    expect(sheet).toContain('val="Archive!$A$1"')
    expect(sheet).toContain('location="Archive!A1"')
    expect(sheet).not.toMatch(/Data!/)
  })
})

describe('the reader reads both ends of a range and names with a period (Codex r8)', () => {
  it('a rename rewrites the second qualified end of a range', () => {
    expect(renameSheetInFormula('=SUM(Data!A1:Data!A10)', 'Data', 'Archive')).toBe(
      '=SUM(Archive!A1:Archive!A10)',
    )
    expect(renameSheetInFormula('=SUM(INDEX(Data!A:A,2):Data!A10)', 'Data', 'Archive')).toBe(
      '=SUM(INDEX(Archive!A:A,2):Archive!A10)',
    )
  })

  it('a hyperlink location names the whole tab before its last !', () => {
    expect(renameSheetInLinkTarget('#Sales Data!A2', 'Data', 'Archive')).toBe('#Sales Data!A2')
    expect(renameSheetInLinkTarget('#Sales Data!A2', 'Sales Data', 'Archive')).toBe('#Archive!A2')
  })

  it('a row insert leaves a sheet-scoped name with a period alone', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      replaceIn(
        parts,
        'xl/worksheets/sheet2.xml',
        '<v>1</v>',
        '<f>Data!q1.sales+Data!A2</f><v>10</v>',
      )
    })
    const saved = await applyCellEditsToXlsx(
      source,
      [],
      [{ sheetName: 'Data', ops: [{ kind: 'insert-rows', index: 0, count: 1 }] }],
    )
    expect(await otherXml(saved.buffer)).toContain('<f>Data!q1.sales+Data!A3</f>')
  })
})

describe('a row shift reaches every formula location (Codex r8)', () => {
  it("a sheet's own hyperlink location moves with its rows after a rename", async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      replaceIn(
        parts,
        'xl/worksheets/sheet1.xml',
        '</dataValidations>',
        '</dataValidations><hyperlinks><hyperlink ref="A2" location="Data!A10"/></hyperlinks>',
      )
    })
    const saved = await applyCellEditsToXlsx(
      source,
      [],
      [{ sheetName: 'Archive', ops: [{ kind: 'insert-rows', index: 0, count: 1 }] }],
      [],
      {
        renames: [{ sheetName: 'Data', newName: 'Archive' }],
        additions: [],
        removals: [],
        order: ['Archive', 'Other'],
      },
    )
    expect(await text(saved.buffer, 'xl/worksheets/sheet1.xml')).toContain('location="Archive!A11"')
  })

  it("a table's calculated column on another tab moves with the rows it reads", async () => {
    const source = await reshaped((parts) => {
      replaceIn(
        parts,
        'xl/tables/table1.xml',
        '<tableColumn id="1" name="Amt"/>',
        '<tableColumn id="1" name="Amt"><calculatedColumnFormula>[@Amt]*Keep!$B$2' +
          '</calculatedColumnFormula></tableColumn>',
      )
    }, buildSatelliteSheetFixture)
    const saved = await applyCellEditsToXlsx(
      source,
      [],
      [{ sheetName: 'Keep', ops: [{ kind: 'insert-rows', index: 0, count: 1 }] }],
    )
    expect(await text(saved.buffer, 'xl/tables/table1.xml')).toContain(
      '<calculatedColumnFormula>[@Amt]*Keep!$B$3</calculatedColumnFormula>',
    )
  })
})

describe('row shifts and renames read formula text as XML everywhere (Codex r9)', () => {
  const insertRowOn = (sheetName: string) => [
    { sheetName, ops: [{ kind: 'insert-rows' as const, index: 0, count: 1 }] },
  ]

  it('a CDATA formula and a threshold on the edited sheet move with its rows', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      replaceIn(
        parts,
        'xl/worksheets/sheet1.xml',
        '<c r="C1"><v>7</v></c>',
        '<c r="C1"><f><![CDATA[A2+1]]></f><v>7</v></c>',
      )
      replaceIn(
        parts,
        'xl/worksheets/sheet1.xml',
        '<dataValidations',
        '<conditionalFormatting sqref="A1"><cfRule type="colorScale" priority="2"><colorScale>' +
          '<cfvo type=\'formula\' val=\'$A$2\'/><cfvo type="max"/><color rgb="FFFF0000"/>' +
          '<color rgb="FF00FF00"/></colorScale></cfRule></conditionalFormatting><dataValidations',
      )
    })
    const saved = await applyCellEditsToXlsx(source, [], insertRowOn('Data'))
    const sheet = (await text(saved.buffer, 'xl/worksheets/sheet1.xml'))!
    expect(sheet).toContain('<f>A3+1</f>')
    expect(sheet).toContain('val="$A$3"')
    expect(sheet).not.toContain('CDATA')
  })

  it("a table's calculated column on its own sheet moves with that sheet's rows", async () => {
    const source = await reshaped((parts) => {
      replaceIn(
        parts,
        'xl/tables/table1.xml',
        '<tableColumn id="1" name="Amt"/>',
        '<tableColumn id="1" name="Amt"><calculatedColumnFormula>$B$2+1' +
          '</calculatedColumnFormula></tableColumn>',
      )
    }, buildSatelliteSheetFixture)
    const saved = await applyCellEditsToXlsx(source, [], insertRowOn('Deco'))
    expect(await text(saved.buffer, 'xl/tables/table1.xml')).toContain(
      '<calculatedColumnFormula>$B$3+1</calculatedColumnFormula>',
    )
  })

  it('a single-quoted hyperlink anchor moves with its row', async () => {
    const source = await otherWith(
      "<hyperlinks><hyperlink ref='B3' location='Other!A10'/></hyperlinks>",
    )
    const sheet = await otherXml(
      (await applyCellEditsToXlsx(source, [], insertRowOn('Other'))).buffer,
    )
    expect(sheet).toMatch(/<hyperlink ref="B4" location="Other!A11"\/>/)
  })

  it('a second qualified end is never read as part of the first address', () => {
    expect(renameSheetInFormula('=SUM(YTD2025!A1:YTD2025!A10)', 'YTD2025', 'Archive')).toBe(
      '=SUM(Archive!A1:Archive!A10)',
    )
  })

  it('a carriage return in a formula string stays one, escaped as Excel writes it', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      replaceIn(
        parts,
        'xl/worksheets/sheet2.xml',
        '<v>1</v>',
        '<f>Data!A1&amp;"&#13;"</f><v>10</v>',
      )
    })
    const saved = await applyCellEditsToXlsx(source, [], [], [], dataToArchive)
    expect(await otherXml(saved.buffer)).toContain('<f>Archive!A1&amp;"_x000D_"</f>')
  })

  it('a hyperlink whose attributes cannot be read fails the rename', async () => {
    const source = await otherWith(
      '<hyperlinks><hyperlink ref="B1" typo location="Data!A2"/></hyperlinks>',
    )
    await expect(applyCellEditsToXlsx(source, [], [], [], dataToArchive)).rejects.toThrow(
      // the canonical reader refuses markup it cannot read before the rename reaches it
      /cannot be read|markup the reader cannot read/,
    )
  })
})

describe('anchors, grid edges and writers (Codex r10)', () => {
  const insertRowOn = (sheetName: string) => [
    { sheetName, ops: [{ kind: 'insert-rows' as const, index: 0, count: 1 }] },
  ]
  /** the structure fixture with `edit` applied to Data's worksheet text */
  const dataWith = (edit: (sheet: string) => string) =>
    reshaped((parts) => {
      dropChain(parts)
      parts.set('xl/worksheets/sheet1.xml', edit(parts.get('xl/worksheets/sheet1.xml')!))
    })
  const dataXml = async (buffer: Buffer) => (await text(buffer, 'xl/worksheets/sheet1.xml'))!
  const afterRules = (xml: string) => (sheet: string) =>
    sheet.replace('</dataValidations>', `</dataValidations>${xml}`)

  it('deleting a row that holds a link and its destination removes the link', async () => {
    const source = await dataWith(
      afterRules('<hyperlinks><hyperlink ref="A3" location="Data!B3"/></hyperlinks>'),
    )
    const saved = await applyCellEditsToXlsx(
      source,
      [],
      [{ sheetName: 'Data', ops: [{ kind: 'remove-rows', index: 2, count: 1 }] }],
    )
    expect(await dataXml(saved.buffer)).not.toContain('<hyperlink ')
  })

  it('a range whose second end is a name keeps its first end', async () => {
    const source = await dataWith((sheet) =>
      sheet.replace('<c r="C1"><v>7</v></c>', '<c r="C1"><f>SUM(A2:YTD2025)</f><v>7</v></c>'),
    )
    const saved = await applyCellEditsToXlsx(source, [], insertRowOn('Data'))
    expect(await dataXml(saved.buffer)).toContain('<f>SUM(A3:YTD2025)</f>')
  })

  it('a range written as two qualified ends shrinks as one range when its first row goes', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      replaceIn(
        parts,
        'xl/worksheets/sheet2.xml',
        '<v>1</v>',
        '<f>SUM(Data!A1:Data!A10)</f><v>1</v>',
      )
    })
    const saved = await applyCellEditsToXlsx(
      source,
      [],
      [{ sheetName: 'Data', ops: [{ kind: 'remove-rows', index: 0, count: 1 }] }],
    )
    expect(await otherXml(saved.buffer)).toContain('<f>SUM(Data!A1:Data!A9)</f>')
  })

  it('a range ending at the last row stays inside the grid', async () => {
    const source = await reshaped((parts) => {
      replaceIn(
        parts,
        'xl/tables/table1.xml',
        '<tableColumn id="1" name="Amt"/>',
        '<tableColumn id="1" name="Amt"><calculatedColumnFormula>SUM($B$2:$B$1048576)' +
          '</calculatedColumnFormula></tableColumn>',
      )
    }, buildSatelliteSheetFixture)
    const saved = await applyCellEditsToXlsx(source, [], insertRowOn('Deco'))
    expect(await text(saved.buffer, 'xl/tables/table1.xml')).toContain(
      '<calculatedColumnFormula>SUM($B$3:$B$1048576)</calculatedColumnFormula>',
    )
  })

  it('a sparkline moves with its row', async () => {
    const source = await dataWith((sheet) =>
      sheet.replace(
        '</worksheet>',
        '<extLst><ext uri="{05C60535-1F16-4fd2-B633-F4F36F0B64E0}" ' +
          'xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">' +
          '<x14:sparklineGroups xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">' +
          '<x14:sparklineGroup><x14:sparklines><x14:sparkline><xm:f>Data!A2:C2</xm:f>' +
          '<xm:sqref>D2</xm:sqref></x14:sparkline></x14:sparklines></x14:sparklineGroup>' +
          '</x14:sparklineGroups></ext></extLst></worksheet>',
      ),
    )
    const sheet = await dataXml(
      (await applyCellEditsToXlsx(source, [], insertRowOn('Data'))).buffer,
    )
    expect(sheet).toContain('<xm:f>Data!A3:C3</xm:f>')
    expect(sheet).toContain('<xm:sqref>D3</xm:sqref>')
  })

  it('anchors are read quote by quote and their range lists split on any whitespace', async () => {
    const source = await dataWith((sheet) =>
      sheet
        .replace('<mergeCell ref="A5:B6"/>', "<mergeCell ref='A5:B6'/>")
        .replace(
          '<dataValidation type="list" sqref="B2:B3">',
          '<dataValidation type="list" sqref="A2&#10;B3">',
        )
        .replace(
          '</dataValidations>',
          '</dataValidations><hyperlinks><hyperlink ref="B2" tooltip="Values > 0" location="Data!A2"/></hyperlinks>',
        ),
    )
    const sheet = await dataXml(
      (await applyCellEditsToXlsx(source, [], insertRowOn('Data'))).buffer,
    )
    expect(sheet).toContain('<mergeCell ref="A6:B7"/>')
    expect(sheet).toContain('sqref="A3 B4"')
    // `>` as the canonical reader writes it in an attribute
    expect(sheet).toMatch(/<hyperlink ref="B3" tooltip="Values (?:>|&gt;) 0" location="Data!A3"\/>/)
  })

  it('a defined name written by a rename keeps a carriage return as a reference', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      replaceIn(
        parts,
        'xl/workbook.xml',
        '</sheets>',
        '</sheets><definedNames><definedName name="Note">Data!A1&amp;"&#13;"</definedName></definedNames>',
      )
    })
    const saved = await applyCellEditsToXlsx(source, [], [], [], dataToArchive)
    expect(await text(saved.buffer, 'xl/workbook.xml')).toContain('Archive!A1&amp;"&#13;"')
  })

  it('a row insert on a sheet of thousands of formulas stays fast', async () => {
    const rows = Array.from(
      { length: 8000 },
      (_, i) =>
        `<row r="${i + 20}"><c r="A${i + 20}"><v>1</v></c><c r="B${i + 20}"><f>A${i + 20}*2</f><v>2</v></c></row>`,
    ).join('')
    const source = await dataWith((sheet) => sheet.replace('</sheetData>', `${rows}</sheetData>`))
    const started = performance.now()
    const saved = await applyCellEditsToXlsx(source, [], insertRowOn('Data'))
    // Hang guard: one pass over 8,000 formulas; a pass per formula takes far longer
    expect(performance.now() - started).toBeLessThan(4000)
    expect(await dataXml(saved.buffer)).toContain('<f>A8020*2</f>')
  })
})

describe('final regression check (Codex r11)', () => {
  const ext = (body: string) =>
    '<extLst><ext uri="{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}" ' +
    'xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" ' +
    'xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">' +
    body +
    '</ext></extLst></worksheet>'
  const dataWith = (edit: (sheet: string) => string) =>
    reshaped((parts) => {
      dropChain(parts)
      parts.set('xl/worksheets/sheet1.xml', edit(parts.get('xl/worksheets/sheet1.xml')!))
    })
  const dataXml = async (buffer: Buffer) => (await text(buffer, 'xl/worksheets/sheet1.xml'))!
  const onData = (kind: 'insert-rows' | 'remove-rows', index: number) => [
    { sheetName: 'Data', ops: [{ kind, index, count: 1 }] },
  ]

  it('an x14 range ending at the last row stays inside the grid', async () => {
    const source = await dataWith((sheet) =>
      sheet.replace(
        '</worksheet>',
        ext(
          '<x14:dataValidations count="1"><x14:dataValidation type="list"><x14:formula1>' +
            '<xm:f>Other!$A$1:$A$2</xm:f></x14:formula1><xm:sqref>B2:B1048576</xm:sqref>' +
            '</x14:dataValidation></x14:dataValidations>',
        ),
      ),
    )
    const saved = await applyCellEditsToXlsx(source, [], onData('insert-rows', 0))
    expect(await dataXml(saved.buffer)).toContain('<xm:sqref>B3:B1048576</xm:sqref>')
  })

  it('a deleted row takes its sparklines with it before the others move', async () => {
    const sparkline = (cell: string, source: string) =>
      `<x14:sparkline><xm:f>${source}</xm:f><xm:sqref>${cell}</xm:sqref></x14:sparkline>`
    const source = await dataWith((sheet) =>
      sheet.replace(
        '</worksheet>',
        ext(
          '<x14:sparklineGroups><x14:sparklineGroup><x14:sparklines>' +
            sparkline('D2', 'Other!A2:C2') +
            sparkline('D3', 'Other!A3:C3') +
            '</x14:sparklines></x14:sparklineGroup></x14:sparklineGroups>',
        ),
      ),
    )
    const saved = await applyCellEditsToXlsx(source, [], onData('remove-rows', 2))
    const sheet = await dataXml(saved.buffer)
    expect(sheet).toContain(sparkline('D2', 'Other!A2:C2'))
    expect(sheet).not.toContain('Other!A3:C3')
    expect(sheet.match(/<xm:sqref>D2<\/xm:sqref>/g)).toHaveLength(1)
  })

  it('a range written high to low survives a deletion elsewhere as written', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      replaceIn(
        parts,
        'xl/worksheets/sheet2.xml',
        '<v>1</v>',
        '<f>SUM(Data!A10:Data!A5)</f><v>1</v>',
      )
    })
    const saved = await applyCellEditsToXlsx(source, [], onData('remove-rows', 19))
    expect(await otherXml(saved.buffer)).toContain('<f>SUM(Data!A10:Data!A5)</f>')
  })

  it('a link destination follows a row moved out of it as a formula does', async () => {
    const source = await otherWith(
      '<hyperlinks><hyperlink ref="B1" location="Data!A2:A4"/></hyperlinks>',
    )
    const { buffer } = await applyCellEditsToXlsx(
      source,
      [],
      [{ sheetName: 'Data', ops: [{ kind: 'move-rows', index: 2, count: 1, before: 5 }] }],
    )
    expect(await otherXml(buffer)).toContain('<hyperlink ref="B1" location="Data!A2:A3"/>')
  })

  it('an x14 rule list keeps its count equal to its rules when one goes with a row', async () => {
    const rule = (cell: string) =>
      '<x14:dataValidation type="list"><x14:formula1><xm:f>Other!$A$1:$A$2</xm:f></x14:formula1>' +
      `<xm:sqref>${cell}</xm:sqref></x14:dataValidation>`
    const withRules = (cells: string[]) =>
      dataWith((sheet) =>
        sheet.replace(
          '</worksheet>',
          ext(
            `<x14:dataValidations count="${cells.length}">${cells.map(rule).join('')}</x14:dataValidations>`,
          ),
        ),
      )
    const one = await dataXml(
      (await applyCellEditsToXlsx(await withRules(['B3', 'B5']), [], onData('remove-rows', 2)))
        .buffer,
    )
    const group = /<x14:dataValidations count="([0-9]+)">([\s\S]*?)<\/x14:dataValidations>/.exec(
      one,
    )
    expect(group?.[1]).toBe('1')
    expect(group?.[2]?.match(/<x14:dataValidation\b/g)).toHaveLength(1)
    expect(one).toContain('<xm:sqref>B4</xm:sqref>')

    const none = await dataXml(
      (await applyCellEditsToXlsx(await withRules(['B3']), [], onData('remove-rows', 2))).buffer,
    )
    expect(none).not.toContain('x14:dataValidations')
  })

  it('appending a validation keeps a rule whose anchor is single-quoted', () => {
    const sheet =
      '<worksheet><sheetData/><dataValidations count="1">' +
      "<dataValidation type='list' sqref='B2'><formula1>\"a,b\"</formula1></dataValidation>" +
      '</dataValidations></worksheet>'
    const saved = applyDvRules(
      sheet,
      [
        {
          ranges: [{ startRow: 2, endRow: 2, startColumn: 2, endColumn: 2 }],
          rule: { type: 'list', formula1: '"x,y"', allowBlank: true },
        },
      ],
      { append: true },
    )
    expect(saved).toContain("sqref='B2'")
    expect(saved).toContain('sqref="C3"')
    expect(saved).toContain('<dataValidations count="2">')
  })
})
