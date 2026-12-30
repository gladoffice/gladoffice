// SPDX-License-Identifier: Apache-2.0
// A save names every part and relationship once: one relationship-id allocator per part,
// part names resolved by the OPC rule into stored entries, attributes and namespaces read
// as XML (docs/spec/editors/spreadsheet.md, Engine; Part names in any letter case).
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import { repairPackage } from '@gladoffice/ooxml-repair'
import { readRelationships, xmlElements } from '@gladoffice/ooxml-repair/opc'
import { applyCellEditsToXlsx } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import {
  assembleWithJsZip,
  createBufferEntrySource,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { relsPathFor } from '@gladoffice/xlsx-gateway/gateway/xlsx-drawing-add'
import { renameSheetInFormula } from '@gladoffice/xlsx-gateway/gateway/xlsx-sheets'
import { planWorkbookChanges } from '../src/web/save-plan'
import { workbookSaveRequestSchema } from '../src/shared/desktop-api/save-schema'
import { buildSatelliteSheetFixture } from './fixture-builder'
import { dropChain, RELS, replaceIn, reshaped, TYPES } from './helpers/reshaped-fixture'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
const WORKSHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml'
const PIVOT_CACHE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.pivotCacheDefinition+xml'

const text = async (buffer: Buffer | Uint8Array, name: string) =>
  (await JSZip.loadAsync(buffer)).file(name)?.async('text')
const removeData = { renames: [], additions: [], removals: ['Data'], order: ['Other'] }
const removeDeco = { renames: [], additions: [], removals: ['Deco'], order: ['Keep'] }
/** the structure fixture's workbook with `sheets` (and `rest`) in place of its own */
const workbookWith = (open: string, sheets: string, rest = '') =>
  `<?xml version="1.0" encoding="UTF-8"?>\n${open}<sheets>${sheets}</sheets>${rest}</workbook>`
const plainOpen = `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}">`
const twoSheets =
  '<sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Other" sheetId="2" r:id="rId2"/>'

describe('one relationship-id allocator per part per save', () => {
  it("a new sheet and the workbook's first dynamic-array formula keep their own relationships", async () => {
    const source = await reshaped(dropChain)
    const saved = await applyCellEditsToXlsx(
      source,
      [
        {
          sheetName: 'Data',
          row: 0,
          column: 5,
          writeValue: true,
          cell: { value: null, formula: '=SEQUENCE(2)' },
        },
      ],
      [],
      [],
      { renames: [], additions: [{ name: 'New' }], removals: [], order: ['Data', 'Other', 'New'] },
    )
    // after the final repair pass, as the app saves
    const repaired = await repairPackage(saved.buffer, 'xlsx')
    const workbook = (await text(repaired, 'xl/workbook.xml'))!
    const rels = readRelationships((await text(repaired, RELS))!)
    const ids = rels.map((rel) => rel.id)
    expect(new Set(ids).size).toBe(ids.length)
    const added = xmlElements(workbook, [MAIN], ['workbook', 'sheets', 'sheet']).find(
      (sheet) => sheet.attributes.get('name') === 'New',
    )!
    const target = rels.find((rel) => rel.id === added.attributes.get('r:id'))!
    expect(target.type).toBe(`${OFFICE}/worksheet`)
    expect(rels.some((rel) => rel.type.endsWith('/sheetMetadata'))).toBe(true)
  })
})

describe('part names resolved once by the OPC rule', () => {
  it('deleting a sheet never removes the part another sheet resolves to', async () => {
    // Data's target `xl/data.xml` is xl/xl/data.xml; Other's `data.xml` is xl/data.xml
    const source = await reshaped((parts) => {
      dropChain(parts)
      parts.set('xl/xl/data.xml', parts.get('xl/worksheets/sheet1.xml')!)
      parts.set('xl/data.xml', parts.get('xl/worksheets/sheet2.xml')!)
      parts.delete('xl/worksheets/sheet1.xml')
      parts.delete('xl/worksheets/sheet2.xml')
      replaceIn(parts, RELS, 'Target="worksheets/sheet1.xml"', 'Target="xl/data.xml"')
      replaceIn(parts, RELS, 'Target="worksheets/sheet2.xml"', 'Target="data.xml"')
      replaceIn(parts, TYPES, '/xl/worksheets/sheet1.xml', '/xl/xl/data.xml')
      replaceIn(parts, TYPES, '/xl/worksheets/sheet2.xml', '/xl/data.xml')
    })
    const saved = await applyCellEditsToXlsx(source, [], [], [], removeData)
    expect(saved.removedEntries).toContain('xl/xl/data.xml')
    expect(await text(saved.buffer, 'xl/data.xml')).toBeDefined()
  })

  it('dropping the calculation chain keeps a part stored under the same name in other capitals', async () => {
    const source = await reshaped((parts) => {
      parts.set('xl/CalcChain.xml', parts.get('xl/worksheets/sheet2.xml')!)
      replaceIn(
        parts,
        TYPES,
        '</Types>',
        `<Override PartName="/xl/CalcChain.xml" ContentType="${WORKSHEET}"/></Types>`,
      )
    })
    const saved = await applyCellEditsToXlsx(source, [
      { sheetName: 'Data', row: 0, column: 0, writeValue: true, cell: { value: 9 } },
    ])
    expect(saved.removedEntries).toContain('xl/calcChain.xml')
    expect(saved.removedEntries).not.toContain('xl/CalcChain.xml')
    expect(await text(saved.buffer, TYPES)).toContain('PartName="/xl/CalcChain.xml"')
  })

  it('deleting a part keeps the override of a part whose name differs only by a percent escape', async () => {
    // the comments are stored as `xl/Report%241.xml`, the cache as `xl/Report$1.xml`
    const source = await reshaped(
      (parts) => {
        parts.set('xl/Report%241.xml', parts.get('xl/comments1.xml')!)
        parts.delete('xl/comments1.xml')
        replaceIn(
          parts,
          'xl/worksheets/_rels/sheet2.xml.rels',
          '../comments1.xml',
          '../Report%25241.xml',
        )
        replaceIn(parts, TYPES, '/xl/comments1.xml', '/xl/Report%25241.xml')
        parts.set('xl/Report$1.xml', `<pivotCacheDefinition xmlns="${MAIN}"/>`)
        replaceIn(
          parts,
          TYPES,
          '</Types>',
          `<Override PartName="/xl/Report%241.xml" ContentType="${PIVOT_CACHE}"/></Types>`,
        )
        replaceIn(
          parts,
          RELS,
          '</Relationships>',
          `<Relationship Id="rId9" Type="${OFFICE}/pivotCacheDefinition" Target="Report%241.xml"/></Relationships>`,
        )
      },
      () => buildSatelliteSheetFixture(),
    )
    const saved = await applyCellEditsToXlsx(source, [], [], [], removeDeco)
    expect(saved.removedEntries).toContain('xl/Report%241.xml')
    const types = (await text(saved.buffer, TYPES))!
    expect(types).toContain('PartName="/xl/Report%241.xml"')
    expect(types).not.toContain('PartName="/xl/Report%25241.xml"')
  })

  it('deleting a sheet keeps a picture a relationship part in other capitals names', async () => {
    const source = await reshaped(
      (parts) => {
        const rels = 'xl/drawings/_rels/drawing2.xml.rels'
        parts.set('xl/drawings/_rels/drawing2.xml.RELS', parts.get(rels)!)
        parts.delete(rels)
      },
      () => buildSatelliteSheetFixture({ sharedImage: true }),
    )
    const saved = await applyCellEditsToXlsx(source, [], [], [], removeDeco)
    expect(saved.removedEntries).toContain('xl/drawings/drawing1.xml')
    expect(saved.removedEntries).not.toContain('xl/media/image1.png')
  })

  it('deleting a sheet keeps a picture named under a namespace spelled with a character reference', async () => {
    const source = await reshaped(
      (parts) =>
        replaceIn(
          parts,
          'xl/drawings/_rels/drawing2.xml.rels',
          'package/2006/relationships"',
          'package/2006/relati&#x6F;nships"',
        ),
      () => buildSatelliteSheetFixture({ sharedImage: true }),
    )
    const saved = await applyCellEditsToXlsx(source, [], [], [], removeDeco)
    expect(saved.removedEntries).not.toContain('xl/media/image1.png')
  })

  it('duplicating a sheet stored at a custom path reads its own relationships part', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      parts.set('xl/custom/source.xml', parts.get('xl/worksheets/sheet1.xml')!)
      parts.delete('xl/worksheets/sheet1.xml')
      parts.set(
        'xl/tables/table1.xml',
        `<table xmlns="${MAIN}" id="1" name="T" displayName="T" ref="A1:B2"><tableColumns count="2"><tableColumn id="1" name="a"/><tableColumn id="2" name="b"/></tableColumns></table>`,
      )
      parts.set(
        'xl/custom/_rels/source.xml.rels',
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="${OFFICE}/table" Target="../tables/table1.xml"/></Relationships>`,
      )
      replaceIn(parts, RELS, 'Target="worksheets/sheet1.xml"', 'Target="custom/source.xml"')
      replaceIn(parts, TYPES, '/xl/worksheets/sheet1.xml', '/xl/custom/source.xml')
    })
    const saved = await applyCellEditsToXlsx(source, [], [], [], {
      renames: [],
      additions: [{ name: 'Copy', sourceSheetName: 'Data' }],
      removals: [],
      order: ['Data', 'Other', 'Copy'],
    })
    // the copy gets a table of its own, found through the source's rels at the custom path
    expect(await text(saved.buffer, 'xl/tables/table2.xml')).toContain('ref="A1:B2"')
    expect(await text(saved.buffer, 'xl/worksheets/_rels/sheet1.xml.rels')).toContain('table2.xml')
  })
})

describe('attributes and namespaces read as XML', () => {
  it("a sheet's relationship id is the attribute in the Office relationships namespace", async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      parts.set(
        'xl/workbook.xml',
        workbookWith(
          `<workbook xmlns="${MAIN}" xmlns:o="${OFFICE}" xmlns:v="urn:vendor" xmlns:mc="${MC}" mc:Ignorable="v">`,
          '<sheet name="Data" sheetId="1" v:id="rId2" o:id="rId1"/><sheet name="Other" sheetId="2" o:id="rId2"/>',
        ),
      )
    })
    const saved = await applyCellEditsToXlsx(source, [], [], [], removeData)
    expect(saved.removedEntries).toContain('xl/worksheets/sheet1.xml')
    expect(saved.removedEntries).not.toContain('xl/worksheets/sheet2.xml')
  })

  it("a new sheet's relationships prefix is declared on the workbook root, never in a comment", async () => {
    const comment = '<!-- sample <x:sheet/> -->'
    const source = await reshaped((parts) => {
      dropChain(parts)
      parts.set(
        'xl/workbook.xml',
        `<?xml version="1.0" encoding="UTF-8"?>\n${comment}<x:workbook xmlns:x="${MAIN}"><x:sheets>` +
          `<x:sheet xmlns:r="${OFFICE}" name="Data" sheetId="1" r:id="rId1"/>` +
          `<x:sheet xmlns:r="${OFFICE}" name="Other" sheetId="2" r:id="rId2"/></x:sheets></x:workbook>`,
      )
    })
    const saved = await applyCellEditsToXlsx(source, [], [], [], {
      renames: [],
      additions: [{ name: 'New' }],
      removals: [],
      order: ['Data', 'Other', 'New'],
    })
    const workbook = (await text(saved.buffer, 'xl/workbook.xml'))!
    expect(workbook).toContain(comment)
    expect(workbook).toMatch(new RegExp(`<x:workbook [^>]*xmlns:r="${OFFICE}"`))
  })

  it('a prefixed pivot cache with a comment still guards and follows its source sheet', async () => {
    const build = (sheetPart: (parts: Map<string, string>) => void) =>
      reshaped((parts) => {
        dropChain(parts)
        parts.set(
          'xl/custom/cache.xml',
          `<!-- cache --><x:pivotCacheDefinition xmlns:x="${MAIN}"><x:cacheSource type="worksheet">` +
            '<x:worksheetSource ref="A1:B4" sheet="Data"/></x:cacheSource></x:pivotCacheDefinition>',
        )
        replaceIn(
          parts,
          RELS,
          '</Relationships>',
          `<Relationship Id="rId9" Type="${OFFICE}/pivotCacheDefinition" Target="custom/cache.xml"/></Relationships>`,
        )
        sheetPart(parts)
      })
    await expect(
      applyCellEditsToXlsx(await build(() => undefined), [], [], [], removeData),
    ).rejects.toThrow(/source data/)
    const renamed = await applyCellEditsToXlsx(await build(() => undefined), [], [], [], {
      renames: [{ sheetName: 'Data', newName: 'Sales' }],
      additions: [],
      removals: [],
      order: ['Sales', 'Other'],
    })
    // the cache part may come back without its prefix (the read normalizes it)
    expect(await text(renamed.buffer, 'xl/custom/cache.xml')).toMatch(
      /<(?:x:)?worksheetSource ref="A1:B4" sheet="Sales"\/>/,
    )
  })

  it('renumbering a sheet-scoped name changes its scope, never text inside another attribute', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      parts.set(
        'xl/workbook.xml',
        workbookWith(
          plainOpen,
          twoSheets,
          `<definedNames><definedName name="Total" comment='original localSheetId="9"' localSheetId="1">Other!$A$1</definedName></definedNames>`,
        ),
      )
    })
    const saved = await applyCellEditsToXlsx(source, [], [], [], removeData)
    const workbook = (await text(saved.buffer, 'xl/workbook.xml'))!
    // the attribute as the canonical reader spells it, its text untouched
    expect(workbook).toContain(`comment="original localSheetId=&quot;9&quot;"`)
    expect(workbook).toMatch(/localSheetId="0">Other!\$A\$1</)
  })

  it('a sheet rename rewrites a defined name stored as CDATA as text', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      parts.set(
        'xl/workbook.xml',
        workbookWith(
          plainOpen,
          twoSheets,
          '<definedNames><definedName name="N"><![CDATA[Data!$A$1]]></definedName></definedNames>',
        ),
      )
    })
    const saved = await applyCellEditsToXlsx(source, [], [], [], {
      renames: [{ sheetName: 'Data', newName: 'Sales' }],
      additions: [],
      removals: [],
      order: ['Sales', 'Other'],
    })
    const workbook = (await text(saved.buffer, 'xl/workbook.xml'))!
    expect(workbook).toContain('<definedName name="N">Sales!$A$1</definedName>')
  })

  it('a tab reorder keeps defined names held in alternate content', async () => {
    const name = '<definedName name="Total">Data!$A$1</definedName>'
    const source = await reshaped((parts) => {
      dropChain(parts)
      parts.set(
        'xl/workbook.xml',
        workbookWith(
          plainOpen,
          twoSheets,
          `<definedNames><mc:AlternateContent xmlns:mc="${MC}"><mc:Choice Requires="x">${name}</mc:Choice>` +
            `<mc:Fallback>${name}</mc:Fallback></mc:AlternateContent></definedNames>`,
        ),
      )
    })
    const saved = await applyCellEditsToXlsx(source, [], [], [], {
      renames: [],
      additions: [],
      removals: [],
      order: ['Other', 'Data'],
    })
    expect((await text(saved.buffer, 'xl/workbook.xml'))!.match(/name="Total"/g)).toHaveLength(2)
  })
})

describe('a save renames first, alone, then writes in final names', () => {
  /** the structure fixture with Other!A1 = `formula` (Data, Other) */
  const withFormula = (formula: string) =>
    reshaped((parts) => {
      dropChain(parts)
      replaceIn(parts, 'xl/worksheets/sheet2.xml', '<v>1</v>', `<f>${formula}</f><v>10</v>`)
    })
  const otherA1 = async (buffer: Buffer) =>
    /<c r="A1"[^>]*><f>([^<]*)<\/f>/.exec((await text(buffer, 'xl/worksheets/sheet2.xml'))!)?.[1]

  it('a chain of renames rewrites each reference once', async () => {
    // Other → Archive, then Data → Other: Data!A10 names the tab now called Other
    const saved = await applyCellEditsToXlsx(await withFormula('Data!A10'), [], [], [], {
      renames: [
        { sheetName: 'Data', newName: 'Other' },
        { sheetName: 'Other', newName: 'Archive' },
      ],
      additions: [],
      removals: [],
      order: ['Other', 'Archive'],
    })
    expect(await otherA1(saved.buffer)).toBe('Other!A10')
  })

  it('swapped tab names rewrite each reference to its own tab', async () => {
    const saved = await applyCellEditsToXlsx(await withFormula('Data!A10+Other!B2'), [], [], [], {
      renames: [
        { sheetName: 'Data', newName: 'Other' },
        { sheetName: 'Other', newName: 'Data' },
      ],
      additions: [],
      removals: [],
      order: ['Other', 'Data'],
    })
    expect(await otherA1(saved.buffer)).toBe('Other!A10+Data!B2')
  })

  it('a row inserted on a new tab named like a renamed one shifts only its own references', async () => {
    const saved = await applyCellEditsToXlsx(
      await withFormula('Data!A10'),
      [],
      [{ sheetName: 'Data', ops: [{ kind: 'insert-rows', index: 0, count: 1 }] }],
      [],
      {
        renames: [{ sheetName: 'Data', newName: 'Archive' }],
        additions: [{ name: 'Data' }],
        removals: [],
        order: ['Archive', 'Other', 'Data'],
      },
    )
    expect(await otherA1(saved.buffer)).toBe('Archive!A10')
  })

  it('the rename parser reads lowercase addresses and leaves other workbooks alone', () => {
    expect(renameSheetInFormula('=Data!a10+[1]Data!A10', 'Data', 'Archive')).toBe(
      '=Archive!a10+[1]Data!A10',
    )
    expect(renameSheetInFormula("=SUM('My Data'!b2:c3)", 'my data', 'Archive')).toBe(
      '=SUM(Archive!b2:c3)',
    )
  })

  it('a print area set before a rename stays on its tab', async () => {
    const saved = await applyCellEditsToXlsx(
      await reshaped(dropChain),
      [],
      [],
      [],
      {
        renames: [{ sheetName: 'Data', newName: 'Archive' }],
        additions: [{ name: 'Data' }],
        removals: [],
        order: ['Archive', 'Other', 'Data'],
      },
      [],
      [],
      [],
      [],
      [],
      null,
      // final names: the area belongs to the renamed tab, now Archive
      [{ sheetName: 'Archive', printArea: 'A1:B3' }],
    )
    const workbook = (await text(saved.buffer, 'xl/workbook.xml'))!
    expect(workbook).toMatch(
      /<definedName name="_xlnm.Print_Area" localSheetId="0">'Archive'!\$A\$1:\$B\$3</,
    )
  })

  it('a hyperlink written in the save keeps the target it was given', async () => {
    const saved = await applyCellEditsToXlsx(
      await reshaped(dropChain),
      [],
      [],
      [],
      {
        renames: [{ sheetName: 'Data', newName: 'Archive' }],
        additions: [{ name: 'Data' }],
        removals: [],
        order: ['Archive', 'Other', 'Data'],
      },
      [],
      [{ sheetName: 'Other', edits: [{ row: 0, column: 2, target: '#Data!B2' }] }],
    )
    expect(await text(saved.buffer, 'xl/worksheets/sheet2.xml')).toContain('location="Data!B2"')
  })
})

describe('a rename rewrites only the formulas that were there before it', () => {
  it('a formula typed on a new sheet named like the renamed one keeps its text', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      replaceIn(parts, 'xl/worksheets/sheet2.xml', '<v>1</v>', '<f>Data!A10</f><v>10</v>')
    })
    const saved = await applyCellEditsToXlsx(
      source,
      [
        {
          // final names: "Data" is the new tab
          sheetName: 'Data',
          row: 0,
          column: 1,
          writeValue: true,
          cell: { value: null, formula: '=Data!A1' },
        },
      ],
      [],
      [],
      {
        renames: [{ sheetName: 'Data', newName: 'Archive' }],
        additions: [{ name: 'Data' }],
        removals: [],
        order: ['Archive', 'Other', 'Data'],
      },
    )
    expect(await text(saved.buffer, 'xl/worksheets/sheet3.xml')).toContain('<f>Data!A1</f>')
    expect(await text(saved.buffer, 'xl/worksheets/sheet2.xml')).toContain('<f>Archive!A10</f>')
  })

  it('a renamed tab and a new tab given its old name keep their own edits', async () => {
    // as the browser saves: the renderer's request through the save planner
    const source = await reshaped(dropChain)
    const edit = (sheetId: string, formula: string) => ({
      sheetId,
      row: 0,
      column: 0,
      writeValue: true,
      value: null,
      formula,
    })
    const request = workbookSaveRequestSchema.parse({
      sessionId: '00000000-0000-0000-0000-000000000000',
      mode: 'save',
      edits: [edit('s1', '=42'), edit('n1', '=99')],
      structuralOps: [],
      chartEdits: [],
      visualEdits: [],
      visualAdditions: [],
      tableAdditions: [],
      pivotAdditions: [],
      sheetOps: [
        { kind: 'rename-sheet', sheetId: 's1', newName: 'Archive' },
        { kind: 'add-sheet', sheetId: 'n1', name: 'Data' },
        { kind: 'set-sheet-hidden', sheetId: 'n1', hidden: true },
      ],
      sheetOrder: ['s1', 's2', 'n1'],
      filterStates: [],
      hyperlinkEdits: [],
      cfStates: [],
      dvStates: [],
      pageSetupStates: [],
      noteStates: [],
      pivotCacheRefreshPaths: [],
      pivotRefreshUpdates: [],
      sheetProtections: [],
      definedNamesState: null,
    })
    const session = {
      sheetNames: new Map([
        ['s1', 'Data'],
        ['s2', 'Other'],
      ]),
    }
    const plan = await planWorkbookChanges(await createBufferEntrySource(source), session, request)
    const saved = await assembleWithJsZip(source, plan)
    expect(await text(saved.buffer, 'xl/worksheets/sheet1.xml')).toMatch(
      /<c r="A1"[^>]*><f>42<\/f>/,
    )
    expect(await text(saved.buffer, 'xl/worksheets/sheet3.xml')).toMatch(
      /<c r="A1"[^>]*><f>99<\/f>/,
    )
    // the visibility change reaches the new tab, not the renamed one
    const sheets = xmlElements(
      (await text(saved.buffer, 'xl/workbook.xml'))!,
      [MAIN],
      ['workbook', 'sheets', 'sheet'],
    )
    const state = (name: string) =>
      sheets.find((sheet) => sheet.attributes.get('name') === name)?.attributes.get('state')
    expect(state('Data')).toBe('hidden')
    expect(state('Archive')).toBeUndefined()
  })

  it('a hidden change on a new tab named like a renamed one hides the new tab', async () => {
    const saved = await applyCellEditsToXlsx(await reshaped(dropChain), [], [], [], {
      renames: [{ sheetName: 'Data', newName: 'Archive' }],
      additions: [{ name: 'Data' }],
      removals: [],
      order: ['Archive', 'Other', 'Data'],
      hiddenChanges: [{ sheetName: 'Data', hidden: true }],
    })
    const sheets = xmlElements(
      (await text(saved.buffer, 'xl/workbook.xml'))!,
      [MAIN],
      ['workbook', 'sheets', 'sheet'],
    )
    const state = (name: string) =>
      sheets.find((sheet) => sheet.attributes.get('name') === name)?.attributes.get('state')
    expect(state('Data')).toBe('hidden')
    expect(state('Archive')).toBeUndefined()
  })
})

describe('pivot sources in every local form', () => {
  /** the fixture with a pivot cache part holding `source`, linked from the workbook */
  const withCache = (source: string, build?: () => Promise<Buffer>) =>
    reshaped((parts) => {
      if (parts.has('xl/calcChain.xml')) dropChain(parts)
      parts.set(
        'xl/pivotCache/pivotCacheDefinition1.xml',
        `<pivotCacheDefinition xmlns="${MAIN}" xmlns:r="${OFFICE}">${source}</pivotCacheDefinition>`,
      )
      replaceIn(
        parts,
        RELS,
        '</Relationships>',
        `<Relationship Id="rId9" Type="${OFFICE}/pivotCacheDefinition" Target="pivotCache/pivotCacheDefinition1.xml"/></Relationships>`,
      )
    }, build)
  const cache = (buffer: Buffer) => text(buffer, 'xl/pivotCache/pivotCacheDefinition1.xml')
  const renameData = {
    renames: [{ sheetName: 'Data', newName: 'Sales' }],
    additions: [],
    removals: [],
    order: ['Sales', 'Other'],
  }

  it('deleting the sheet of a table a pivot reads from is refused', async () => {
    const source = await withCache(
      '<cacheSource type="worksheet"><worksheetSource name="decotable"/></cacheSource>',
      () => buildSatelliteSheetFixture(),
    )
    await expect(applyCellEditsToXlsx(source, [], [], [], removeDeco)).rejects.toThrow(
      /source data from table "DecoTable"/,
    )
  })

  it('a column change inside a table a pivot reads is refused', async () => {
    const source = await withCache(
      '<cacheSource type="worksheet"><worksheetSource name="DecoTable"/></cacheSource>',
      () => buildSatelliteSheetFixture(),
    )
    await expect(
      applyCellEditsToXlsx(
        source,
        [],
        [{ sheetName: 'Deco', ops: [{ kind: 'remove-cols', index: 0, count: 1 }] }],
      ),
    ).rejects.toThrow(/source data from "Deco"/)
  })

  it('a table stored in other capitals still guards its pivot', async () => {
    const source = await withCache(
      '<cacheSource type="worksheet"><worksheetSource name="DecoTable"/></cacheSource>',
      async () =>
        reshaped((parts) => {
          parts.set('xl/Tables/Table1.xml', parts.get('xl/tables/table1.xml')!)
          parts.delete('xl/tables/table1.xml')
          replaceIn(parts, TYPES, '/xl/tables/table1.xml', '/xl/Tables/Table1.xml')
          replaceIn(
            parts,
            'xl/worksheets/_rels/sheet2.xml.rels',
            '../tables/table1.xml',
            '../Tables/Table1.xml',
          )
        }, buildSatelliteSheetFixture),
    )
    await expect(applyCellEditsToXlsx(source, [], [], [], removeDeco)).rejects.toThrow(
      /source data from table "DecoTable"/,
    )
  })

  it('a rename rewrites consolidation range sets and deleting their sheet is refused', async () => {
    const consolidation =
      '<cacheSource type="consolidation"><consolidation><rangeSets count="2">' +
      '<rangeSet ref="A1:B4" sheet="Data"/><rangeSet ref="A1:B4" sheet="Other"/>' +
      '</rangeSets></consolidation></cacheSource>'
    const renamed = await applyCellEditsToXlsx(
      await withCache(consolidation),
      [],
      [],
      [],
      renameData,
    )
    const xml = (await cache(renamed.buffer))!
    expect(xml).toContain('<rangeSet ref="A1:B4" sheet="Sales"/>')
    expect(xml).toContain('<rangeSet ref="A1:B4" sheet="Other"/>')
    await expect(
      applyCellEditsToXlsx(await withCache(consolidation), [], [], [], removeData),
    ).rejects.toThrow(/source data/)
  })

  it('a pivot reading from another workbook ignores a local tab of the same name', async () => {
    const external =
      '<cacheSource type="worksheet"><worksheetSource ref="A1:B4" sheet="Data" r:id="rId1"/></cacheSource>'
    const renamed = await applyCellEditsToXlsx(await withCache(external), [], [], [], renameData)
    expect(await cache(renamed.buffer)).toContain('sheet="Data" r:id="rId1"')
    const removed = await applyCellEditsToXlsx(await withCache(external), [], [], [], removeData)
    expect(await cache(removed.buffer)).toContain('sheet="Data" r:id="rId1"')
  })
})

describe('relationships of parts in any place', () => {
  it("a package-root worksheet's relationships part is _rels/<name>.rels", async () => {
    expect(relsPathFor('data.xml')).toBe('_rels/data.xml.rels')
    const source = await reshaped((parts) => {
      dropChain(parts)
      parts.set('data.xml', parts.get('xl/worksheets/sheet1.xml')!)
      parts.delete('xl/worksheets/sheet1.xml')
      replaceIn(parts, TYPES, '/xl/worksheets/sheet1.xml', '/data.xml')
      replaceIn(parts, RELS, 'Target="worksheets/sheet1.xml"', 'Target="/data.xml"')
      parts.set(
        '_rels/data.xml.rels',
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="${OFFICE}/hyperlink" Target="https://example.com/" TargetMode="External"/></Relationships>`,
      )
    })
    const saved = await applyCellEditsToXlsx(source, [], [], [], {
      renames: [],
      additions: [{ name: 'Copy', sourceSheetName: 'Data' }],
      removals: [],
      order: ['Data', 'Other', 'Copy'],
    })
    // the new part takes the smallest free name: sheet1.xml, as the worksheet lives at data.xml
    expect(await text(saved.buffer, 'xl/worksheets/_rels/sheet1.xml.rels')).toContain(
      'https://example.com/',
    )
  })

  it('a note on a package-root worksheet links its parts from the package root', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      parts.set('data.xml', parts.get('xl/worksheets/sheet1.xml')!)
      parts.delete('xl/worksheets/sheet1.xml')
      replaceIn(parts, TYPES, '/xl/worksheets/sheet1.xml', '/data.xml')
      replaceIn(parts, RELS, 'Target="worksheets/sheet1.xml"', 'Target="/data.xml"')
    })
    const saved = await applyCellEditsToXlsx(
      source,
      [],
      [],
      [],
      undefined,
      [],
      [],
      [],
      [],
      [],
      null,
      [],
      [{ sheetName: 'Data', notes: [{ row: 0, column: 0, author: '', text: 'root note' }] }],
    )
    const rels = readRelationships((await text(saved.buffer, '_rels/data.xml.rels'))!)
    const targets = rels.map((rel) => rel.target).sort()
    expect(targets).toEqual(['xl/comments1.xml', 'xl/drawings/vmlDrawing1.vml'])
  })

  it("a new sheet's relationship id uses the prefix bound to the Office namespace", async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      parts.set(
        'xl/workbook.xml',
        workbookWith(
          `<workbook xmlns="${MAIN}" xmlns:r="urn:vendor" xmlns:o="${OFFICE}">`,
          '<sheet name="Data" sheetId="1" o:id="rId1"/><sheet name="Other" sheetId="2" o:id="rId2"/>',
        ),
      )
    })
    const saved = await applyCellEditsToXlsx(source, [], [], [], {
      renames: [],
      additions: [{ name: 'New' }],
      removals: [],
      order: ['Data', 'Other', 'New'],
    })
    const workbook = (await text(saved.buffer, 'xl/workbook.xml'))!
    expect(workbook).toMatch(/<sheet name="New" sheetId="\d+" o:id="rId\d+"\/>/)
    expect(workbook).toContain('xmlns:r="urn:vendor"')
  })
})
