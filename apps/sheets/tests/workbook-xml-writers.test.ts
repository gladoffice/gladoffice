// SPDX-License-Identifier: Apache-2.0
// Every workbook.xml writer saves into a prefixed workbook that also has a comment (the
// read-time prefix pass leaves such a part as it is), through the span writers
// (docs/spec/editors/spreadsheet.md, Excel still recalculates).
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import { applyCellEditsToXlsx } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { applyDefinedNamesState } from '@gladoffice/xlsx-gateway/gateway/xlsx-defined-names'
import { applyHyperlinkEdits } from '@gladoffice/xlsx-gateway/gateway/xlsx-hyperlinks'
import { applyPrintAreas } from '@gladoffice/xlsx-gateway/gateway/xlsx-page-setup'
import { addWorkbookPivotCache } from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot-add'
import { applyWorkbookProtection } from '@gladoffice/xlsx-gateway/gateway/xlsx-protection'
import { dropChain, RELS, replaceIn, reshaped } from './helpers/reshaped-fixture'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE_RELS = 'http://schemas.openxmlformats.org/package/2006/relationships'

/** the structure fixture's workbook, `x:`-prefixed, with a comment and `inner` at its end */
const prefixed = (inner = '') =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<!-- written by a vendor -->` +
  `<x:workbook xmlns:x="${MAIN}" xmlns:r="${OFFICE}">` +
  '<x:bookViews><x:workbookView activeTab="1"/></x:bookViews><x:sheets>' +
  '<x:sheet name="Data" sheetId="1" r:id="rId1"/><x:sheet name="Other" sheetId="2" r:id="rId2"/>' +
  `</x:sheets>${inner}</x:workbook>`

/** a save of the structure fixture with that workbook; its saved workbook.xml */
async function savedWorkbook(
  inner: string,
  save: (source: Buffer) => Promise<{ buffer: Buffer }>,
): Promise<string> {
  const source = await reshaped((parts) => {
    dropChain(parts)
    parts.set('xl/workbook.xml', prefixed(inner))
  })
  const saved = await save(source)
  return (await JSZip.loadAsync(saved.buffer)).file('xl/workbook.xml')!.async('text')
}

describe('workbook.xml writers on a prefixed workbook with a comment', () => {
  it('defined names are saved into a prefixed workbook with a comment', () => {
    const xml = applyDefinedNamesState(
      prefixed(
        '<x:definedNames><x:definedName name="Old">Data!$A$2</x:definedName></x:definedNames>',
      ),
      { names: [{ name: 'Total', formula: '=Data!A1' }], preserveNames: [] },
    )
    expect(xml).toContain(
      '</x:sheets><x:definedNames><x:definedName name="Total">Data!A1</x:definedName></x:definedNames>',
    )
    expect(xml).not.toContain('Old')
    const created = applyDefinedNamesState(prefixed(), {
      names: [{ name: 'Total', formula: '=Data!A1', sheetIndex: 1 }],
      preserveNames: [],
    })
    expect(created).toContain(
      '</x:sheets><x:definedNames><x:definedName name="Total" localSheetId="1">Data!A1</x:definedName></x:definedNames></x:workbook>',
    )
  })

  it('a print area is saved into a prefixed workbook with a comment', () => {
    const xml = applyPrintAreas(prefixed(), [{ sheetName: 'Other', printArea: 'A1:B2' }])
    expect(xml).toContain(
      `<x:definedNames><x:definedName name="_xlnm.Print_Area" localSheetId="1">'Other'!$A$1:$B$2</x:definedName></x:definedNames>`,
    )
    expect(applyPrintAreas(xml, [{ sheetName: 'Other', printArea: null }])).toBe(prefixed())
  })

  it('workbook protection is set and cleared in a prefixed workbook with a comment', () => {
    const locked = applyWorkbookProtection(prefixed(), true)
    expect(locked).toContain('<x:workbookProtection lockStructure="1"/><x:bookViews>')
    expect(applyWorkbookProtection(locked, false)).toBe(prefixed())
    // after workbookPr, but never between it and the alternate content that follows it
    const alternate = '<mc:AlternateContent xmlns:mc="urn:mc"/>'
    const withPr = prefixed().replace('<x:bookViews>', `<x:workbookPr/>${alternate}<x:bookViews>`)
    expect(applyWorkbookProtection(withPr, true)).toContain(
      `${alternate}<x:workbookProtection lockStructure="1"/><x:bookViews>`,
    )
  })

  it('a pivot cache entry is added to a prefixed workbook with a comment', () => {
    expect(addWorkbookPivotCache(prefixed(), 3, 'rId9')).toContain(
      '</x:sheets><x:pivotCaches><x:pivotCache cacheId="3" r:id="rId9"/></x:pivotCaches></x:workbook>',
    )
  })

  it('an edited save sets fullCalcOnLoad in a prefixed workbook with a comment', async () => {
    const workbook = await savedWorkbook('', (source) =>
      applyCellEditsToXlsx(source, [
        { sheetName: 'Data', row: 0, column: 0, writeValue: true, cell: { value: 9 } },
      ]),
    )
    expect(workbook).toContain('</x:sheets><x:calcPr fullCalcOnLoad="1"/></x:workbook>')
  })

  it('a sheet rename and removal re-point names and the active tab in a prefixed workbook with a comment', async () => {
    const workbook = await savedWorkbook(
      '<x:definedNames><x:definedName name="N" localSheetId="1">Other!$A$1</x:definedName></x:definedNames>',
      (source) =>
        applyCellEditsToXlsx(source, [], [], [], {
          renames: [{ sheetName: 'Other', newName: 'Sales' }],
          additions: [],
          removals: ['Data'],
          order: ['Sales'],
        }),
    )
    expect(workbook).not.toContain('name="Data"')
    expect(workbook).toContain(
      '<x:definedName name="N" localSheetId="0">Sales!$A$1</x:definedName>',
    )
    expect(workbook).toContain('<x:workbookView activeTab="0"/>')
  })

  it('a row deletion shifts defined names in a prefixed workbook with a comment', async () => {
    const workbook = await savedWorkbook(
      '<x:definedNames><x:definedName name="Ten">Data!$A$10</x:definedName></x:definedNames>',
      (source) =>
        applyCellEditsToXlsx(
          source,
          [],
          [{ sheetName: 'Data', ops: [{ kind: 'remove-rows' as const, index: 4, count: 2 }] }],
        ),
    )
    expect(workbook).toContain('<x:definedName name="Ten">Data!$A$8</x:definedName>')
  })

  it('a pivot cache stored under another name still guards its source sheet', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      parts.set(
        'xl/custom/cache.xml',
        `<pivotCacheDefinition xmlns="${MAIN}"><cacheSource type="worksheet">` +
          '<worksheetSource ref="A1:B4" sheet="Data"/></cacheSource></pivotCacheDefinition>',
      )
      replaceIn(
        parts,
        RELS,
        '</Relationships>',
        `<Relationship Id="rId9" Type="${OFFICE}/pivotCacheDefinition" Target="custom/cache.xml"/></Relationships>`,
      )
    })
    const rows = [
      { sheetName: 'Data', ops: [{ kind: 'remove-rows' as const, index: 0, count: 1 }] },
    ]
    await expect(applyCellEditsToXlsx(source, [], rows)).rejects.toThrow(/pivot table/)
    await expect(
      applyCellEditsToXlsx(source, [], [], [], {
        renames: [],
        additions: [],
        removals: ['Data'],
        order: ['Other'],
      }),
    ).rejects.toThrow(/pivot table/)
  })

  it('a hyperlink is added to a prefixed relationships part with a comment', () => {
    const { relsXml } = applyHyperlinkEdits(
      `<worksheet xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheetData/></worksheet>`,
      `<!-- written by a vendor --><p:Relationships xmlns:p="${PACKAGE_RELS}"></p:Relationships>`,
      [{ row: 0, column: 0, target: 'https://example.com/' }],
    )
    expect(relsXml).toContain(
      `<p:Relationship Id="rId1" Type="${OFFICE}/hyperlink" Target="https://example.com/" TargetMode="External"/></p:Relationships>`,
    )
  })
})
