// SPDX-License-Identifier: Apache-2.0
// Each place of src/gateway/xlsx-sheets.ts, xlsx-hyperlinks.ts, xlsx-namespace.ts,
// xlsx-defined-names.ts and xlsx-protection.ts where ours runs instead of upstream's (UPSTREAM.md):
// an update that loses one fails here.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import { applyDefinedNamesState } from '../src/gateway/xlsx-defined-names'
import { applyPlanToXlsx } from '../src/gateway/xlsx-gateway'
import { applyHyperlinkEdits } from '../src/gateway/xlsx-hyperlinks'
import {
  ensureRelationshipNamespace,
  normalizeOoxmlPartPrefix,
} from '../src/gateway/xlsx-namespace'
import { applyWorkbookProtection } from '../src/gateway/xlsx-protection'
import * as sheets from '../src/gateway/xlsx-sheets'
import * as ours from '../src/glad/sheet-list'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const TYPES = 'http://schemas.openxmlformats.org/package/2006/content-types'

/** a prefix of its own and either quote, as XML allows and upstream's patterns miss */
const WORKBOOK =
  `<x:workbook xmlns:x="${MAIN}" xmlns:r="${OFFICE}"><x:sheets>` +
  `<x:sheet name='Data' sheetId='7' r:id='rId1'/><x:sheet name="Other" sheetId='9' r:id="rId2"/>` +
  `</x:sheets><x:definedNames><x:definedName name='Total' localSheetId='0'>Data!$A$1</x:definedName>` +
  '</x:definedNames></x:workbook>'
const PREFIXED_RELS =
  `<p:Relationships xmlns:p="${RELS}">` +
  `<p:Relationship Id='rId1' Type='${OFFICE}/worksheet' Target='worksheets/sheet1.xml'/></p:Relationships>`
const PIVOT_CACHE =
  `<x:pivotCacheDefinition xmlns:x="${MAIN}"><x:cacheSource type="worksheet">` +
  `<x:worksheetSource ref="A1:B2" sheet='Data'/></x:cacheSource></x:pivotCacheDefinition>`

describe('the list of sheets', () => {
  it('is read with any prefix and quote', () => {
    expect(sheets.parseSheetElements(WORKBOOK).map(({ name }) => name)).toEqual(['Data', 'Other'])
    expect(sheets.maxSheetIdInWorkbook(WORKBOOK)).toBe(9)
    expect(sheets.readAttribute(`<sheet name='Data'/>`, 'name')).toBe('Data')
  })

  it('is written with the prefix of the file', () => {
    const plan = { renames: [], additions: [], removals: [], order: ['Other', 'Data'] }
    expect(sheets.applySheetPlanToWorkbookXml(WORKBOOK, plan, [])).toMatch(
      /name="Other".*name='Data'.*localSheetId="1"/,
    )
  })

  it('a renamed tab in a plan of ids keeps the name a vendor gave it', async () => {
    const zip = new JSZip()
    zip.file(
      'xl/workbook.xml',
      `<workbook xmlns="${MAIN}" xmlns:v="urn:v"><sheets><sheet v:name="own" name="Data" sheetId="1"/></sheets></workbook>`,
    )
    const { buffer } = await applyPlanToXlsx(
      await zip.generateAsync({ type: 'nodebuffer' }),
      {
        sheetRenames: [{ sheetId: 's1', before: 'Data', after: 'New' }],
        cellChanges: [],
      } as unknown as Parameters<typeof applyPlanToXlsx>[1],
      { s1: 'Data' },
    )
    const saved = (await JSZip.loadAsync(buffer)).file('xl/workbook.xml')!
    expect(await saved.async('text')).toContain('<sheet v:name="own" name="New" sheetId="1"/>')
  })

  it('a copied sheet may have names the editor does not model', () => {
    const area = WORKBOOK.replace("'Total'", '"_xlnm.Print_Area"')
    const plain = area.replaceAll('x:', '').replaceAll(':x=', '=').replaceAll(`='0'`, '="0"')
    expect(() => sheets.assertNoSheetScopedDefinedNames(plain, 'Data')).not.toThrow()
  })
})

describe('references to a sheet', () => {
  const rename = (formula: string) => sheets.renameSheetInFormula(formula, 'Data', 'New')

  it('a span of sheets names both ends', () => {
    expect(rename('SUM(Data:Other!A1)')).toBe('SUM(New:Other!A1)')
    expect(sheets.formulaReferencesSheet('SUM(Data:Other!A1)', 'Other')).toBe(true)
    expect(sheets.formatSheetQualifier('R')).toBe("'R'")
  })

  it('are found in every formula of a part, sparklines and new chart types too', () => {
    const sparkline = '<x14:sparkline><xm:f>Data!A1:A9</xm:f></x14:sparkline>'
    expect(sheets.renameSheetReferencesInWorksheet(sparkline, 'Data', 'New')).toContain('New!A1:A9')
    expect(sheets.worksheetReferencesSheet(sparkline, 'Data')).toBe(true)
    expect(sheets.chartReferencesSheet('<cx:f>Data!A1</cx:f>', 'Data')).toBe(true)
  })

  it('are found in names and pivot sources with any prefix and quote', () => {
    const renamed = ours.renameSheetReferencesInDefinedNames(WORKBOOK, 'Data', 'New')
    expect(renamed).toContain('New!$A$1')
    expect(sheets.definedNamesReferenceSheet(WORKBOOK, 'Data', new Set())).toBe(true)
    expect(sheets.pivotCacheReadsFromSheet(PIVOT_CACHE, 'data')).toBe(true)
    expect(ours.renameSheetInPivotCacheSource(PIVOT_CACHE, 'Data', 'New')).toContain('New')
  })
})

describe('relationships and content types keep the prefix of the file', () => {
  it('relationships', () => {
    expect(sheets.parseRelationships(PREFIXED_RELS)).toHaveLength(1)
    expect(sheets.removeRelationshipById(PREFIXED_RELS, 'rId1')).not.toContain('rId1')
    const added = sheets.addWorksheetRelationship(PREFIXED_RELS, 'rId2', 'worksheets/sheet2.xml')
    expect(added).toMatch(/<p:Relationship [^>]*rId2/)
  })

  it('content types', () => {
    const types = `<t:Types xmlns:t="${TYPES}"><t:Override PartName='/xl/a.xml' ContentType='a'/></t:Types>`
    expect(sheets.addWorksheetOverride(types, 'xl/b.xml')).toMatch(/<t:Override [^>]*b\.xml/)
    expect(sheets.removePartOverride(types, 'xl/a.xml')).not.toContain('a.xml')
  })
})

describe('the small writers', () => {
  it('removing a merged cell link also removes its external address', () => {
    const sheet =
      '<worksheet><sheetData/><mergeCells><mergeCell ref="A1:B1"/></mergeCells>' +
      '<hyperlinks><hyperlink ref="A1:B1" r:id="rId1"/></hyperlinks></worksheet>'
    const rels = `<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${OFFICE}/hyperlink" Target="https://example.com/" TargetMode="External"/></Relationships>`
    const patch = applyHyperlinkEdits(sheet, rels, [{ row: 0, column: 0, target: null }])
    expect(patch.worksheetXml).not.toContain('<hyperlink')
    expect(patch.relsXml).not.toContain('example.com')
  })

  it('removing the link at A2 leaves A3 and A4 linked to the same address', () => {
    const sheet =
      '<worksheet><sheetData/><hyperlinks><hyperlink ref="A2:A4" r:id="rId1" tooltip="Details"/></hyperlinks></worksheet>'
    const rels = `<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${OFFICE}/hyperlink" Target="https://example.com/" TargetMode="External"/></Relationships>`
    const patch = applyHyperlinkEdits(sheet, rels, [{ row: 1, column: 0, target: null }])
    expect(patch.worksheetXml).toBe(sheet.replace('A2:A4', 'A3:A4'))
    expect(patch.relsXml).toBe(rels)
  })

  it('a link goes into relationships with a prefix', () => {
    const edits = [{ row: 0, column: 0, target: 'https://example.com/' }]
    const { relsXml } = applyHyperlinkEdits(
      '<worksheet><sheetData/></worksheet>',
      PREFIXED_RELS,
      edits,
    )
    expect(relsXml).toMatch(/<p:Relationship [^>]*example\.com/)
  })

  it('a part that binds r to something else is refused', () => {
    expect(() => ensureRelationshipNamespace('<worksheet xmlns:r="urn:other"/>')).toThrow(
      'urn:other',
    )
  })

  it('a prefixed part with a comment loses its prefix', () => {
    const part = `<x:worksheet xmlns:x="${MAIN}"><!-- made by hand --><x:sheetData/></x:worksheet>`
    expect(normalizeOoxmlPartPrefix(part)).toContain('<sheetData/>')
  })

  it('names and protection are written with the prefix of the workbook', () => {
    const state = { names: [{ name: 'Rate', formula: '=1' }], preserveNames: [] }
    expect(applyDefinedNamesState(WORKBOOK, state)).toContain('<x:definedName name="Rate">')
    expect(applyWorkbookProtection(WORKBOOK, true)).toContain('<x:workbookProtection ')
  })
})
