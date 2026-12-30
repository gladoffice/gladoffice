// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// docs/spec/editors/spreadsheet.md, Relationships (Codex review 12): one lookup of the
// workbook and its worksheets for the planner, the cross-sheet pass and the removal of
// formula results, by namespace-resolved ids and exact relationship types.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { NonCanonicalPart } from '../src/glad/canonical-xml'
import { formulaResultsRemoved } from '../src/glad/formula-results'
import { workbookParts } from '../src/glad/workbook-parts'
import {
  applyCellEditsToXlsx,
  createBufferEntrySource,
  planCellEditsToXlsx,
  readBasicWorkbook,
} from '../src/gateway/xlsx-gateway'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships'
const sheet = (rows: string) =>
  `<worksheet xmlns="${MAIN}"><sheetData>${rows}</sheetData></worksheet>`

const parts = (extra: Record<string, string> = {}) =>
  new Map<string, string>([
    [
      '[Content_Types].xml',
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>`,
    ],
    [
      '_rels/.rels',
      `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      'xl/_rels/workbook.xml.rels',
      `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`,
    ],
    [
      'xl/workbook.xml',
      `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="One" sheetId="1" r:id="rId1"/><sheet name="Two" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    ],
    ['xl/worksheets/sheet1.xml', sheet('<row r="1"><c r="A1"><v>1</v></c></row>')],
    ['xl/worksheets/sheet2.xml', sheet('<row r="1"><c r="A1"><v>2</v></c></row>')],
    ...Object.entries(extra),
  ])
const sourceOf = (map: Map<string, string>) => ({
  paths: async () => [...map.keys()],
  readText: async (path: string) => {
    const text = map.get(path)
    if (text === undefined) throw new Error(`missing ${path}`)
    return text
  },
})
async function zip(map: Map<string, string>): Promise<Buffer> {
  const out = new JSZip()
  for (const [name, text] of map) out.file(name, text)
  return out.generateAsync({ type: 'nodebuffer' })
}

describe('workbookParts', () => {
  // P1-2: `r` declared for an extension, the Office id under another prefix
  it('reads a sheet id by its namespace, never by the spelling r:id', async () => {
    const map = parts({
      'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:rel="${REL}" xmlns:r="urn:vendor"><sheets><sheet name="One" sheetId="1" rel:id="rId1" r:id="rId2"/><sheet name="Two" sheetId="2" rel:id="rId2"/></sheets></workbook>`,
    })
    const { sheets } = await workbookParts(sourceOf(map))
    expect(sheets.get('One')).toBe('xl/worksheets/sheet1.xml')
    const plan = await planCellEditsToXlsx(await createBufferEntrySource(await zip(map)), [
      { sheetName: 'One', row: 0, column: 0, writeValue: true, cell: { value: 4242 } },
    ])
    expect(plan.replaced.get('xl/worksheets/sheet1.xml')).toContain('<v>4242</v>')
    expect(plan.replaced.has('xl/worksheets/sheet2.xml')).toBe(false)
  })

  // P1-7: a vendor type that ends like officeDocument names no workbook
  it('takes only the exact officeDocument and worksheet types', async () => {
    const map = parts({
      '_rels/.rels': `<Relationships xmlns="${PKG}"><Relationship Id="rId0" Type="https://example.test/vendor/officeDocument" Target="xl/other.xml"/><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      'xl/other.xml': `<workbook xmlns="${MAIN}"><sheets/></workbook>`,
      'xl/worksheets/sheet2.xml': sheet(`<row r="1"><c r="A1"><f>'One'!A1</f><v>10</v></c></row>`),
      // a vendor relationship that ends like worksheet names no worksheet (Codex review 13)
      'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId9" Type="https://example.test/vendor/worksheet" Target="worksheets/decoy.xml"/></Relationships>`,
      'xl/worksheets/decoy.xml': sheet(`<row r="1"><c r="A1"><f>1</f><v>7</v></c></row>`),
    })
    const { workbook, worksheets } = await workbookParts(sourceOf(map))
    expect(workbook).toBe('xl/workbook.xml')
    expect(worksheets).toEqual(['xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml'])
    const { replaced } = await formulaResultsRemoved(sourceOf(map))
    expect(replaced.get('xl/worksheets/sheet2.xml')).not.toContain('<v>10</v>')
  })

  it('refuses a sheet with two Office ids, two sheets of one name or one part', async () => {
    for (const sheets of [
      `<sheet name="One" sheetId="1" r:id="rId1" rel:id="rId2"/>`,
      `<sheet name="One" sheetId="1" r:id="rId1"/><sheet name="One" sheetId="2" r:id="rId2"/>`,
      `<sheet name="One" sheetId="1" r:id="rId1"/><sheet name="Two" sheetId="2" r:id="rId1"/>`,
    ])
      await expect(
        workbookParts(
          sourceOf(
            parts({
              'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${REL}" xmlns:rel="${REL}"><sheets>${sheets}</sheets></workbook>`,
            }),
          ),
        ),
      ).rejects.toThrow(NonCanonicalPart)
  })

  // P2: a sheet stored outside xl/worksheets still follows a row insertion on another sheet
  it('the cross-sheet pass finds worksheets by relationship, wherever they are stored', async () => {
    const map = parts({
      'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/worksheet" Target="other/summary.xml"/></Relationships>`,
      'xl/other/summary.xml': sheet(`<row r="1"><c r="A1"><f>One!A1</f></c></row>`),
    })
    map.delete('xl/worksheets/sheet2.xml')
    const plan = await planCellEditsToXlsx(
      await createBufferEntrySource(await zip(map)),
      [],
      [{ sheetName: 'One', ops: [{ kind: 'insert-rows', index: 0, count: 1 }] }],
    )
    expect(plan.replaced.get('xl/other/summary.xml')).toContain('<f>One!A2</f>')
  })

  it('a relationship the save does not need never refuses it, and stays as it is', async () => {
    // as LibreOffice writes _rels/.rels, and targets that name no part at all
    const packageRels = `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId5" Type="${REL}/customXml" Target="../customXml/item1.xml"/><Relationship Id="rId6" Type="${REL}/customXml" Target="customXml/%ZZ.xml"/><Relationship Id="rId7" Type="${REL}/customXml" Target="../../../../etc/passwd"/></Relationships>`
    const map = parts({ '_rels/.rels': packageRels, 'customXml/item1.xml': '<a/>' })
    const book = map.get('xl/_rels/workbook.xml.rels')!
    map.set(
      'xl/_rels/workbook.xml.rels',
      book.replace(
        '</',
        `<Relationship Id="rId8" Type="${REL}/theme" Target="//host/theme.xml"/></`,
      ),
    )
    const saved = await applyCellEditsToXlsx(await zip(map), [
      { sheetName: 'One', row: 0, column: 0, writeValue: true, cell: { value: 7 } },
    ])
    const out = await JSZip.loadAsync(saved.buffer)
    expect(await out.file('_rels/.rels')!.async('string')).toBe(packageRels)
    expect(await out.file('xl/_rels/workbook.xml.rels')!.async('string')).toContain('//host/')
    expect(await out.file('customXml/item1.xml')!.async('string')).toBe('<a/>')
    const names = (archive: JSZip) => Object.keys(archive.files).filter((n) => !n.endsWith('/'))
    expect(names(out).sort()).toEqual([...map.keys()].sort())
  })

  it('a workbook, a worksheet or the cell metadata whose target names no part refuses', async () => {
    for (const [name, type, target] of [
      ['_rels/.rels', 'officeDocument', 'xl/workbook.xml'],
      ['xl/_rels/workbook.xml.rels', 'worksheet', 'worksheets/sheet1.xml'],
      ['xl/_rels/workbook.xml.rels', 'sheetMetadata', ''],
    ] as const) {
      const map = parts()
      const bad = `<Relationship Id="rId9" Type="${REL}/${type}" Target="%ZZ.xml"/>`
      const rels = map.get(name)!
      map.set(
        name,
        target
          ? rels.replace(`Target="${target}"`, 'Target="%ZZ.xml"')
          : rels.replace('</', `${bad}</`),
      )
      await expect(workbookParts(sourceOf(map)), type).rejects.toThrow(
        `a target that does not name a part (%ZZ.xml) in ${name}`,
      )
      await workbookParts(sourceOf(map), { read: true })
    }
  })

  // a read is not a save: a workbook the save refuses still reads (spreadsheet.md, Canonical
  // parts, or no save)
  it('a workbook the save refuses still reads its sheets', async () => {
    const book = await zip(
      parts({
        'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${REL}" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><sheets><sheet name="One" sheetId="1" r:id="rId1"/><sheet name="Two" sheetId="2" r:id="rId2"/></sheets><mc:AlternateContent><mc:Choice Requires="x15"><calcPr calcId="1"/></mc:Choice><mc:Fallback><calcPr calcId="1"/></mc:Fallback></mc:AlternateContent></workbook>`,
      }),
    )
    const read = await readBasicWorkbook(book)
    expect(Object.values(read.sheetNamesById)).toEqual(['One', 'Two'])
    await expect(
      planCellEditsToXlsx(await createBufferEntrySource(book), [
        { sheetName: 'One', row: 0, column: 0, writeValue: true, cell: { value: 3 } },
      ]),
    ).rejects.toThrow(NonCanonicalPart)
  })

  // a chart sheet is a sheet too: found by name, never a worksheet whose values are removed
  it('finds a chart sheet by name and keeps it out of the worksheets', async () => {
    const found = await workbookParts(
      sourceOf(
        parts({
          'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/chartsheet" Target="chartsheets/sheet1.xml"/></Relationships>`,
          'xl/chartsheets/sheet1.xml': '<chartsheet/>',
        }),
      ),
    )
    expect(found.sheets.get('Two')).toBe('xl/chartsheets/sheet1.xml')
    expect(found.worksheets).toEqual(['xl/worksheets/sheet1.xml'])
  })

  // Codex review 14, P1-2: a workbook whose fixed-array record comes first gets the
  // dynamic one on a new spill anchor, so the next save shrinks it; Codex review 15: the
  // metadata linked as Excel links it, and a second save after the reopen
  it('a new spill anchor takes the record marked dynamic, not a fixed one before it', async () => {
    const xda = 'http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray'
    const flag = (value: string) =>
      `<bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="${value}" fCollapsed="0"/></ext></extLst></bk>`
    const spill = [2, 3, 4, 5, 6]
      .map((row) =>
        row === 2
          ? '<row r="2"><c r="M2" cm="2"><f t="array" ref="M2:M6">SEQUENCE(5)</f><v>1</v></c></row>'
          : `<row r="${row}"><c r="M${row}"><v>${row - 1}</v></c></row>`,
      )
      .join('')
    const map = parts({
      'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${REL}/sheetMetadata" Target="metadata.xml"/></Relationships>`,
      'xl/metadata.xml':
        `<metadata xmlns="${MAIN}" xmlns:xda="${xda}"><metadataTypes count="1"><metadataType name="XLDAPR"/></metadataTypes>` +
        `<futureMetadata name="XLDAPR" count="2">${flag('0')}${flag('1')}</futureMetadata>` +
        '<cellMetadata count="2"><bk><rc t="1" v="0"/></bk><bk><rc t="1" v="1"/></bk></cellMetadata></metadata>',
      'xl/worksheets/sheet1.xml': sheet(spill),
    })
    const save = async (
      before: Map<string, string>,
      edits: Parameters<typeof planCellEditsToXlsx>[1],
    ) => {
      const plan = await planCellEditsToXlsx(
        await createBufferEntrySource(await zip(before)),
        edits,
      )
      const saved = new Map(before)
      for (const [name, text] of [...plan.replaced, ...plan.added]) saved.set(name, text)
      const written = edits.map(({ row, column }) => ({ row, column }))
      const batch = {
        written: new Map([['One', written]]),
        structural: new Map(),
        renames: new Map(),
      }
      const { replaced } = await formulaResultsRemoved(sourceOf(saved), sourceOf(before), batch)
      for (const [name, text] of replaced) saved.set(name, text)
      return saved
    }
    const first = await save(map, [
      {
        sheetName: 'One',
        row: 1,
        column: 12,
        writeValue: true,
        cell: { value: null, formula: '=SEQUENCE(2)' },
      },
      { sheetName: 'One', row: 5, column: 12, writeValue: true, cell: { value: 99 } },
    ])
    expect(first.get('xl/worksheets/sheet1.xml')).toMatch(/<c r="M2"[^>]*cm="2"/)
    const second = await save(first, [
      { sheetName: 'One', row: 0, column: 0, writeValue: true, cell: { value: 5 } },
    ])
    expect(second.get('xl/worksheets/sheet1.xml')).toMatch(/<c r="M6"[^>]*><v>99<\/v>/)
  })

  // Codex review 14, P1-1: a new part's name is never one the package used, whatever its case
  // and, Codex review 15, whatever number the removed part carries (no arithmetic on it)
  it.each([
    ['Sheet2.xml', 'xl/worksheets/sheet3.xml'],
    ['Sheet1700000000000000000.xml', 'xl/worksheets/sheet2.xml'],
  ])(
    'a sheet added while %s is removed takes the smallest free name, %s',
    async (removed, expected) => {
      const map = parts({
        'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/worksheet" Target="worksheets/${removed}"/></Relationships>`,
        [`xl/worksheets/${removed}`]: sheet(
          '<row r="1"><c r="A1"><f t="array" ref="A1:A2">ROW(1:2)</f><v>1</v></c></row><row r="2"><c r="A2"><v>2</v></c></row>',
        ),
      })
      map.delete('xl/worksheets/sheet2.xml')
      const plan = await planCellEditsToXlsx(
        await createBufferEntrySource(await zip(map)),
        [{ sheetName: 'New', row: 1, column: 0, writeValue: true, cell: { value: 99 } }],
        [],
        [],
        { renames: [], additions: [{ name: 'New' }], removals: ['Two'], order: ['One', 'New'] },
      )
      const added = [...plan.added.keys()].filter((name) => name.startsWith('xl/worksheets/'))
      expect(added).toEqual([expected])
      const saved = new Map(map)
      for (const [name, text] of [...plan.replaced, ...plan.added]) saved.set(name, text)
      for (const name of plan.removedEntries) saved.delete(name)
      const part = (await workbookParts(sourceOf(saved))).sheets.get('New')!
      const batch = {
        written: new Map(),
        structural: new Map(),
        renames: new Map(),
        added: new Map([['New', { written: [{ row: 1, column: 0 }], structural: [] }]]),
      }
      const { replaced } = await formulaResultsRemoved(sourceOf(saved), sourceOf(map), batch)
      expect(replaced.get(part) ?? saved.get(part)).toContain('<v>99</v>')
    },
  )

  // Codex review 16: a name whose relationships part is left over is not free, and a
  // removed sheet takes its relationships part along whatever its letter case
  it('a leftover relationships part keeps its name taken; a removal finds it in any case', async () => {
    const PKGREL = `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/comments" Target="../comments1.xml"/></Relationships>`
    const leftover = parts({ 'xl/worksheets/_rels/sheet3.xml.rels': PKGREL })
    const added = await planCellEditsToXlsx(
      await createBufferEntrySource(await zip(leftover)),
      [],
      [],
      [],
      { renames: [], additions: [{ name: 'New' }], removals: [], order: ['One', 'Two', 'New'] },
    )
    expect([...added.added.keys()].filter((name) => /worksheets\/sheet/.test(name))).toEqual([
      'xl/worksheets/sheet4.xml',
    ])
    const cased = parts({
      'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/Sheet1.xml"/><Relationship Id="rId2" Type="${REL}/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`,
      'xl/worksheets/Sheet1.xml': sheet('<row r="1"><c r="A1"><v>1</v></c></row>'),
      'xl/worksheets/_rels/sheet1.xml.rels': PKGREL,
      'xl/comments1.xml': `<comments xmlns="${MAIN}"><authors/><commentList/></comments>`,
    })
    cased.delete('xl/worksheets/sheet1.xml')
    const removed = await planCellEditsToXlsx(
      await createBufferEntrySource(await zip(cased)),
      [],
      [],
      [],
      { renames: [], additions: [], removals: ['One'], order: ['Two'] },
    )
    expect(removed.removedEntries).toEqual(
      expect.arrayContaining([
        'xl/worksheets/Sheet1.xml',
        'xl/worksheets/_rels/sheet1.xml.rels',
        'xl/comments1.xml',
      ]),
    )
  })

  // Codex review 13, P1-1: a sheet deleted and added again under its name is the new sheet
  it('a sheet deleted and added again by name keeps what the batch wrote there', async () => {
    const map = parts({
      'xl/worksheets/sheet1.xml': sheet(
        '<row r="1"><c r="A1"><f t="array" ref="A1:A2">SEQUENCE(2)</f><v>1</v></c></row><row r="2"><c r="A2"><v>2</v></c></row>',
      ),
    })
    const bytes = await zip(map)
    const plan = await planCellEditsToXlsx(
      await createBufferEntrySource(bytes),
      [{ sheetName: 'One', row: 1, column: 0, writeValue: true, cell: { value: 99 } }],
      [],
      [],
      {
        renames: [],
        additions: [{ name: 'One' }],
        removals: ['One'],
        order: ['One', 'Two'],
      },
    )
    const saved = new Map(map)
    for (const [name, text] of [...plan.replaced, ...plan.added]) saved.set(name, text)
    for (const name of plan.removedEntries) saved.delete(name)
    const part = (await workbookParts(sourceOf(saved))).sheets.get('One')!
    expect(part).not.toBe('xl/worksheets/sheet1.xml')
    const batch = {
      written: new Map(),
      structural: new Map(),
      renames: new Map(),
      added: new Map([['One', { written: [{ row: 1, column: 0 }], structural: [] }]]),
    }
    const { replaced } = await formulaResultsRemoved(sourceOf(saved), sourceOf(map), batch)
    expect(replaced.get(part) ?? saved.get(part)).toContain('<v>99</v>')
  })

  it('a duplicate keeps its print area and titles when the original is deleted', async () => {
    const map = parts()
    const path = 'xl/workbook.xml'
    map.set(
      path,
      map
        .get(path)!
        .replace(
          '</sheets>',
          '</sheets><definedNames>' +
            '<definedName name="_xlnm.Print_Area" localSheetId="0">One!$A$1:$B$3</definedName>' +
            '<definedName name="_xlnm.Print_Titles" localSheetId="0">One!$1:$1</definedName>' +
            '<definedName name="Other" localSheetId="1">One!$A$1</definedName></definedNames>',
        ),
    )
    const plan = await planCellEditsToXlsx(
      await createBufferEntrySource(await zip(map)),
      [],
      [],
      [],
      {
        additions: [{ name: 'Copy', sourceSheetName: 'One' }],
        renames: [],
        removals: ['One'],
        order: ['Two', 'Copy'],
      },
    )
    const xml = plan.replaced.get(path)
    expect(xml).toContain('name="_xlnm.Print_Area" localSheetId="1">Copy!$A$1:$B$3<')
    expect(xml).toContain('name="_xlnm.Print_Titles" localSheetId="1">Copy!$1:$1<')
    expect(xml).toContain('name="Other" localSheetId="0">#REF!<')
  })

  // Codex review 13, P1-2: a copy made in the same save follows a row insert elsewhere
  it('a sheet copied in the save is shifted by a row insert on another sheet', async () => {
    const map = parts({
      'xl/worksheets/sheet2.xml': sheet('<row r="1"><c r="A1"><f>One!A1</f></c></row>'),
    })
    const plan = await planCellEditsToXlsx(
      await createBufferEntrySource(await zip(map)),
      [],
      [{ sheetName: 'One', ops: [{ kind: 'insert-rows', index: 0, count: 1 }] }],
      [],
      {
        renames: [],
        additions: [{ name: 'Copy', sourceSheetName: 'Two' }],
        removals: [],
        order: ['One', 'Two', 'Copy'],
      },
    )
    expect(plan.replaced.get('xl/worksheets/sheet2.xml')).toContain('<f>One!A2</f>')
    const copy = [...plan.added].find(([name]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))!
    expect(copy[1]).toContain('<f>One!A2</f>')
  })

  // build-26 coordinator decision: a comment in the package relationships is read past, as
  // the namespace-aware writers read it, by a read and a save alike
  it('a read and a save take a commented package relationship as it is', async () => {
    const map = parts({
      '_rels/.rels': `<?xml version="1.0"?><!--exported locally--><Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    })
    expect(Object.values((await readBasicWorkbook(await zip(map))).sheetNamesById)).toEqual([
      'One',
      'Two',
    ])
    expect([...(await workbookParts(sourceOf(map))).sheets.keys()]).toEqual(['One', 'Two'])
  })

  // Codex review 13: the sheets are the direct children of the workbook's one <sheets>
  it('takes only the top-level sheet list; a list inside AlternateContent reads but never saves', async () => {
    const decoy = parts({
      'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${REL}" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:ext="urn:ext" mc:Ignorable="ext"><ext:history><sheet name="One" sheetId="9" r:id="rId2"/></ext:history><sheets><sheet name="One" sheetId="1" r:id="rId1"/><sheet name="Two" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    })
    expect((await workbookParts(sourceOf(decoy))).sheets.get('One')).toBe(
      'xl/worksheets/sheet1.xml',
    )
    const fallback = parts({
      'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${REL}" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:AlternateContent><mc:Fallback><sheets><sheet name="One" sheetId="1" r:id="rId1"/><sheet name="Two" sheetId="2" r:id="rId2"/></sheets></mc:Fallback></mc:AlternateContent></workbook>`,
    })
    expect((await workbookParts(sourceOf(fallback), { read: true })).sheets.get('One')).toBe(
      'xl/worksheets/sheet1.xml',
    )
    await expect(workbookParts(sourceOf(fallback))).rejects.toThrow(
      'a <sheets> inside mc:AlternateContent',
    )
    // Codex review 14: the public reader takes the same list
    const archived = decoy
      .get('xl/workbook.xml')!
      .replace('<sheet name="One" sheetId="9"', '<sheet name="Archived" sheetId="9"')
    decoy.set('xl/workbook.xml', archived)
    expect(Object.values((await readBasicWorkbook(await zip(decoy))).sheetNamesById)).toEqual([
      'One',
      'Two',
    ])
  })

  // Codex review 13: Excel's macro sheets, in Microsoft's relationship namespace
  it('finds macro sheets by their Microsoft relationship types', async () => {
    const MS = 'http://schemas.microsoft.com/office/2006/relationships'
    const found = await workbookParts(
      sourceOf(
        parts({
          'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${MS}/xlMacrosheet" Target="macrosheets/sheet1.xml"/><Relationship Id="rId2" Type="${MS}/xlIntlMacrosheet" Target="macrosheets/sheet2.xml"/></Relationships>`,
          'xl/macrosheets/sheet1.xml': '<xm:macrosheet xmlns:xm="urn:x"/>',
          'xl/macrosheets/sheet2.xml': '<xm:macrosheet xmlns:xm="urn:x"/>',
        }),
      ),
      { read: true },
    )
    expect(found.sheets.get('One')).toBe('xl/macrosheets/sheet1.xml')
    expect(found.sheets.get('Two')).toBe('xl/macrosheets/sheet2.xml')
    expect(found.worksheets).toEqual([])
  })

  // Codex review 15: the kind is the tab's own relationship, not any relationship to its part
  it('a chart sheet with a stray worksheet relationship is still no worksheet', async () => {
    const source = await createBufferEntrySource(
      await zip(
        parts({
          'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/chartsheet" Target="chartsheets/sheet1.xml"/><Relationship Id="rId9" Type="${REL}/worksheet" Target="chartsheets/sheet1.xml"/></Relationships>`,
          'xl/chartsheets/sheet1.xml': `<chartsheet xmlns="${MAIN}"/>`,
        }),
      ),
    )
    await expect(
      planCellEditsToXlsx(source, [], [], [], {
        renames: [],
        additions: [{ name: 'Copy', sourceSheetName: 'Two' }],
        removals: [],
        order: ['One', 'Two', 'Copy'],
      }),
    ).rejects.toThrow('"Two" is a chart sheet')
  })

  // Codex review 14, P1-4: no write path edits or copies a macro sheet as a worksheet
  it('refuses to duplicate or edit a macro sheet', async () => {
    const MS = 'http://schemas.microsoft.com/office/2006/relationships'
    const source = await createBufferEntrySource(
      await zip(
        parts({
          'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${MS}/xlMacrosheet" Target="macrosheets/sheet1.xml"/></Relationships>`,
          'xl/macrosheets/sheet1.xml':
            '<xm:macrosheet xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><sheetData/></xm:macrosheet>',
        }),
      ),
    )
    await expect(
      planCellEditsToXlsx(source, [], [], [], {
        renames: [],
        additions: [{ name: 'Copy', sourceSheetName: 'Two' }],
        removals: [],
        order: ['One', 'Two', 'Copy'],
      }),
    ).rejects.toThrow('"Two" is a dialog or macro sheet')
    await expect(
      planCellEditsToXlsx(source, [
        { sheetName: 'Two', row: 0, column: 0, writeValue: true, cell: { value: 1 } },
      ]),
    ).rejects.toThrow('"Two" is a dialog or macro sheet')
  })

  // Codex review 13: one resolver per read, one index of the entries
  it('a read resolves the workbook once, however many sheets it has', async () => {
    const book = (count: number) => {
      const list = Array.from({ length: count }, (_, i) => i + 1)
      const map = parts({
        'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${list.map((i) => `<sheet name="S${i}" sheetId="${i}" r:id="rId${i}"/>`).join('')}</sheets></workbook>`,
        'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PKG}">${list.map((i) => `<Relationship Id="rId${i}" Type="${REL}/worksheet" Target="worksheets/sheet${i}.xml"/>`).join('')}</Relationships>`,
      })
      for (const i of list) map.set(`xl/worksheets/sheet${i}.xml`, sheet(''))
      return zip(map)
    }
    let reads = 0
    const spy = (bytes: Buffer) => bytes
    const relsReads = async (count: number) => {
      const bytes = spy(await book(count))
      const before = reads
      const original = String.prototype.toLowerCase
      String.prototype.toLowerCase = function (this: string) {
        reads += 1
        return original.call(this)
      }
      try {
        await readBasicWorkbook(bytes)
      } finally {
        String.prototype.toLowerCase = original
      }
      return reads - before
    }
    const small = await relsReads(50)
    const large = await relsReads(100)
    // linear: twice the sheets, about twice the folded names, never four or eight times
    expect(large).toBeLessThan(small * 3)
  })
})
