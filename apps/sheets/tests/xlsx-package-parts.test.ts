// SPDX-License-Identifier: Apache-2.0
// The save planner reads the package's own XML (relationships, content types, the
// workbook's sheet list) as XML, and finds parts through relationships in any letter case
// (docs/spec/editors/spreadsheet.md, Engine; Part names in any letter case).
import JSZip from 'jszip'
import { describe, expect, it, vi } from 'vitest'

import {
  applyCellEditsToXlsx,
  createBufferEntrySource,
  planCellEditsToXlsx,
  readBasicWorkbook,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { applyVisualEdits } from '@gladoffice/xlsx-gateway/gateway/xlsx-drawing-edit'
import * as opc from '@gladoffice/ooxml-repair/opc'
import {
  buildKitchenSinkFixture,
  buildSatelliteSheetFixture,
  buildSheetsFixture,
} from './fixture-builder'
import {
  dropChain,
  moveOther,
  relationship,
  RELS,
  replaceIn,
  reshaped,
  TYPES,
} from './helpers/reshaped-fixture'

vi.mock('@gladoffice/ooxml-repair/opc', async (original) => {
  const actual = await original<typeof import('@gladoffice/ooxml-repair/opc')>()
  return {
    ...actual,
    readRelationships: vi.fn(actual.readRelationships),
    readOverrides: vi.fn(actual.readOverrides),
  }
})

const SHEET = 'Data'
const editA1 = { sheetName: SHEET, row: 0, column: 0, writeValue: true, cell: { value: 9 } }
const removeData = { renames: [], additions: [], removals: ['Data'], order: ['Other'] }
const deleteRows = [
  { sheetName: SHEET, ops: [{ kind: 'remove-rows' as const, index: 4, count: 2 }] },
]
const withoutComments = (xml: string) => xml.replace(/<!--[\s\S]*?-->/g, '')

/** a reader that records the parts it reads */
async function watched(source: Buffer) {
  const entries = await createBufferEntrySource(source)
  const read: string[] = []
  return {
    read,
    source: {
      ...entries,
      paths: () => entries.paths(),
      has: (path: string) => entries.has(path),
      readText: (path: string) => {
        read.push(path)
        return entries.readText(path)
      },
    },
  }
}

describe('the calculation chain', () => {
  it('a cell edit keeps a worksheet stored under the calculation chain name', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      parts.set('xl/CalcChain.xml', parts.get('xl/worksheets/sheet2.xml')!)
      parts.delete('xl/worksheets/sheet2.xml')
      replaceIn(parts, TYPES, '/xl/worksheets/sheet2.xml', '/xl/CalcChain.xml')
      replaceIn(parts, RELS, 'Target="worksheets/sheet2.xml"', 'Target="CalcChain.xml"')
    })
    const saved = await applyCellEditsToXlsx(source, [editA1])
    expect(saved.removedEntries).toEqual([])
    const zip = await JSZip.loadAsync(saved.buffer)
    expect(await zip.file('xl/CalcChain.xml')!.async('text')).toContain('<worksheet')
    expect(await zip.file(TYPES)!.async('text')).toContain('PartName="/xl/CalcChain.xml"')
    expect(await zip.file(RELS)!.async('text')).toContain('Target="CalcChain.xml"')
  })

  it('a cell edit drops a calculation chain stored at another path', async () => {
    const source = await reshaped((parts) => {
      parts.set('xl/chains/chain.xml', parts.get('xl/calcChain.xml')!)
      parts.delete('xl/calcChain.xml')
      replaceIn(parts, TYPES, 'PartName="/xl/calcChain.xml"', 'PartName="/xl/chains/chain.xml"')
      replaceIn(parts, RELS, 'Target="calcChain.xml"', 'Target="chains/chain.xml"')
    })
    const saved = await applyCellEditsToXlsx(source, [editA1])
    expect(saved.removedEntries).toEqual(['xl/chains/chain.xml'])
    const zip = await JSZip.loadAsync(saved.buffer)
    expect(zip.file('xl/chains/chain.xml')).toBeNull()
    expect(await zip.file(TYPES)!.async('text')).not.toContain('chain.xml')
    expect(await zip.file(RELS)!.async('text')).not.toContain('calcChain')
  })

  it('a cell edit drops a calculation chain whose relationship uses single quotes', async () => {
    const source = await reshaped((parts) => {
      const rel = relationship(parts, 'rId4')
      replaceIn(parts, RELS, rel, rel.replace(/"/g, "'"))
    })
    const saved = await applyCellEditsToXlsx(source, [editA1])
    expect(saved.removedEntries).toEqual(['xl/calcChain.xml'])
    const zip = await JSZip.loadAsync(saved.buffer)
    const rels = await zip.file(RELS)!.async('text')
    expect(rels).not.toContain('calcChain')
    expect(rels).toContain('Target="worksheets/sheet2.xml"')
  })

  it('an edit only on a worksheet in a mis-cased folder still drops the calculation chain', async () => {
    const source = await reshaped((parts) => moveOther(parts, 'WorkSheets/sheet2.xml'))
    const saved = await applyCellEditsToXlsx(source, [{ ...editA1, sheetName: 'Other' }])
    expect(saved.removedEntries).toEqual(['xl/calcChain.xml'])
  })

  it('only the calcChain relationship type names the chain, and never a commented one', async () => {
    const source = await reshaped((parts) => {
      parts.set('xl/extras/ledger.xml', '<ledger/>')
      parts.set('xl/extras/notes.xml', '<notes/>')
      replaceIn(
        parts,
        RELS,
        '</Relationships>',
        // a vendor type whose last segment is calcChain is not the chain
        '<Relationship Id="rX" Type="https://vendor.example/relationships/calcChain" Target="extras/ledger.xml"/>' +
          '<!-- <Relationship Id="rY" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/calcChain" Target="extras/notes.xml"/> -->' +
          '</Relationships>',
      )
    })
    const saved = await applyCellEditsToXlsx(source, [editA1])
    expect(saved.removedEntries).toEqual(['xl/calcChain.xml'])
    const zip = await JSZip.loadAsync(saved.buffer)
    expect(zip.file('xl/extras/ledger.xml')).not.toBeNull()
    expect(zip.file('xl/extras/notes.xml')).not.toBeNull()
  })

  it('a processing instruction names no relationship', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      parts.set('customXml/item1.xml', '<item/>')
      replaceIn(
        parts,
        RELS,
        '</Relationships>',
        '<?history <Relationship Id="rZ" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/calcChain" Target="../customXml/item1.xml"/> ?></Relationships>',
      )
    })
    const saved = await applyCellEditsToXlsx(source, [editA1])
    expect(saved.removedEntries).toEqual([])
    const zip = await JSZip.loadAsync(saved.buffer)
    expect(zip.file('customXml/item1.xml')).not.toBeNull()
  })

  it('a chain relationship and override written with end tags go with the chain', async () => {
    const source = await reshaped((parts) => {
      const rel = relationship(parts, 'rId4')
      replaceIn(parts, RELS, rel, rel.replace('/>', '></Relationship>'))
      const override = /<Override PartName="\/xl\/calcChain.xml"[^>]*\/>/.exec(
        parts.get(TYPES)!,
      )![0]
      replaceIn(parts, TYPES, override, override.replace('/>', '></Override>'))
    })
    const saved = await applyCellEditsToXlsx(source, [editA1])
    expect(saved.removedEntries).toEqual(['xl/calcChain.xml'])
    const zip = await JSZip.loadAsync(saved.buffer)
    expect(await zip.file(RELS)!.async('text')).not.toContain('calcChain')
    expect(await zip.file(TYPES)!.async('text')).not.toContain('calcChain')
  })

  it('the live chain relationship and override go, not commented copies before them', async () => {
    const source = await reshaped((parts) => {
      const rel = relationship(parts, 'rId4')
      replaceIn(parts, RELS, rel, `<!-- ${rel} -->${rel}`)
      const override = /<Override PartName="\/xl\/calcChain.xml"[^>]*\/>/.exec(
        parts.get(TYPES)!,
      )![0]
      replaceIn(parts, TYPES, override, `<!-- ${override} -->${override}`)
    })
    const saved = await applyCellEditsToXlsx(source, [editA1])
    expect(saved.removedEntries).toEqual(['xl/calcChain.xml'])
    const zip = await JSZip.loadAsync(saved.buffer)
    expect(withoutComments(await zip.file(RELS)!.async('text'))).not.toContain('calcChain')
    expect(withoutComments(await zip.file(TYPES)!.async('text'))).not.toContain('calcChain')
  })

  it('a part named xl/calcChain.xml that is not the chain survives', async () => {
    const source = await reshaped((parts) => {
      // the chain lives elsewhere; a worksheet's drawing is stored as xl/calcChain.xml
      parts.set('xl/chains/cache.xml', parts.get('xl/calcChain.xml')!)
      parts.set('xl/calcChain.xml', '<xdr:wsDr xmlns:xdr="urn:drawing"/>')
      replaceIn(parts, RELS, 'Target="calcChain.xml"', 'Target="chains/cache.xml"')
      replaceIn(parts, TYPES, 'PartName="/xl/calcChain.xml"', 'PartName="/xl/chains/cache.xml"')
      parts.set(
        'xl/worksheets/_rels/sheet1.xml.rels',
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rD" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../calcChain.xml"/></Relationships>',
      )
    })
    const saved = await applyCellEditsToXlsx(source, [editA1])
    expect(saved.removedEntries).toEqual(['xl/chains/cache.xml'])
    const zip = await JSZip.loadAsync(saved.buffer)
    expect(await zip.file('xl/calcChain.xml')!.async('text')).toContain('wsDr')
  })

  it('an edit saves when every workbook relationship and the chain override use single quotes', async () => {
    const source = await reshaped((parts) => {
      parts.set(
        RELS,
        parts
          .get(RELS)!
          .replace(/<Relationship\b[^>]*\/>/g, (element) => element.replace(/"/g, "'")),
      )
      replaceIn(parts, TYPES, 'PartName="/xl/calcChain.xml"', "PartName='/xl/calcChain.xml'")
    })
    const saved = await applyCellEditsToXlsx(source, [editA1])
    expect(saved.removedEntries).toEqual(['xl/calcChain.xml'])
    const zip = await JSZip.loadAsync(saved.buffer)
    expect(await zip.file('xl/worksheets/sheet1.xml')!.async('text')).toContain('<v>9</v>')
    expect(await zip.file(TYPES)!.async('text')).not.toMatch(/calcChain/i)
  })

  it('an edit without a calculation chain never reads the content types', async () => {
    const { read, source } = await watched(await reshaped(dropChain))
    await planCellEditsToXlsx(source, [editA1])
    expect(read).not.toContain(TYPES)
  })

  it('a rename alone never reads the content types', async () => {
    const { read, source } = await watched(await reshaped(dropChain))
    await planCellEditsToXlsx(source, [], [], [], {
      renames: [{ sheetName: 'Other', newName: 'Sales' }],
      additions: [],
      removals: [],
      order: ['Data', 'Sales'],
    })
    expect(read).not.toContain(TYPES)
  })
})

describe('worksheets are the parts the relationships name', () => {
  it('a row deletion shifts references in a worksheet stored under a mis-cased folder', async () => {
    const source = await reshaped((parts) => moveOther(parts, 'WorkSheets/sheet2.xml'))
    const saved = await applyCellEditsToXlsx(source, [], deleteRows)
    const zip = await JSZip.loadAsync(saved.buffer)
    expect(await zip.file('xl/WorkSheets/sheet2.xml')!.async('text')).toContain('<f>Data!A8</f>')
  })

  it('a worksheet stored under xl/charts/ is shifted as a worksheet', async () => {
    const source = await reshaped((parts) => moveOther(parts, 'charts/sheet2.xml'))
    const saved = await applyCellEditsToXlsx(source, [], deleteRows)
    const zip = await JSZip.loadAsync(saved.buffer)
    expect(await zip.file('xl/charts/sheet2.xml')!.async('text')).toContain('<f>Data!A8</f>')
  })

  it('a worksheet stored under any name and extension is shifted', async () => {
    const source = await reshaped((parts) => moveOther(parts, 'custom/data.part'))
    const saved = await applyCellEditsToXlsx(source, [], deleteRows)
    const zip = await JSZip.loadAsync(saved.buffer)
    expect(await zip.file('xl/custom/data.part')!.async('text')).toContain('<f>Data!A8</f>')
  })

  it('a part in the worksheets folder no relationship names is left alone', async () => {
    const vendor = '<vendor><f>Data!A10</f></vendor>'
    const source = await reshaped((parts) => parts.set('xl/WorkSheets/vendor.xml', vendor))
    const saved = await applyCellEditsToXlsx(source, [], [], [], {
      renames: [{ sheetName: 'Data', newName: 'Sales' }],
      additions: [],
      removals: [],
      order: ['Sales', 'Other'],
    })
    const zip = await JSZip.loadAsync(saved.buffer)
    expect(await zip.file('xl/WorkSheets/vendor.xml')!.async('text')).toBe(vendor)
  })

  it('deleting a sheet a worksheet in a mis-cased folder references leaves #REF! there', async () => {
    const source = await reshaped((parts) => moveOther(parts, 'WorkSheets/sheet2.xml'))
    const { buffer } = await applyCellEditsToXlsx(source, [], [], [], removeData)
    expect(await text(buffer, 'xl/WorkSheets/sheet2.xml')).toContain('<f>#REF!</f>')
  })

  it('deleting a sheet a worksheet its relationship names in another letter case references leaves #REF! there', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      moveOther(parts, 'calcchain.xml')
      replaceIn(parts, RELS, 'Target="calcchain.xml"', 'Target="calcChain.xml"')
    })
    const { buffer } = await applyCellEditsToXlsx(source, [], [], [], removeData)
    expect(await text(buffer, 'xl/calcchain.xml')).toContain('<f>#REF!</f>')
  })

  it('a save parses the workbook relationships once', async () => {
    const source = await reshaped(dropChain)
    const relsText = (await (await createBufferEntrySource(source)).readText(RELS)) as string
    const parses = async (save: () => Promise<unknown>) => {
      const spy = vi.mocked(opc.readRelationships)
      spy.mockClear()
      await save()
      return spy.mock.calls.filter(([xml]) => xml === relsText).length
    }
    expect(await parses(() => applyCellEditsToXlsx(source, [editA1]))).toBe(1)
    expect(
      await parses(() => applyCellEditsToXlsx(source, [editA1, { ...editA1, sheetName: 'Other' }])),
    ).toBe(1)
    expect(await parses(() => applyCellEditsToXlsx(source, [], [], [], renameOther))).toBe(1)
  })
})

const renameOther = {
  renames: [{ sheetName: 'Other', newName: 'Sales' }],
  additions: [],
  removals: [],
  order: ['Data', 'Sales'],
}
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE_RELS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const text = async (buffer: Buffer, name: string) =>
  (await JSZip.loadAsync(buffer)).file(name)!.async('text')

describe('package XML is written by span and matched by namespace and path', () => {
  it('deleting a sheet from a prefixed workbook with a comment removes its sheet element', async () => {
    const source = await reshaped((parts) =>
      parts.set(
        'xl/workbook.xml',
        `<?xml version="1.0" encoding="UTF-8"?>\n<!-- written by a vendor -->` +
          `<x:workbook xmlns:x="${MAIN}" xmlns:r="${OFFICE}"><x:sheets>` +
          '<x:sheet name="Data" sheetId="1" r:id="rId1"/><x:sheet name="Other" sheetId="2" r:id="rId2"/>' +
          '</x:sheets></x:workbook>',
      ),
    )
    const saved = await applyCellEditsToXlsx(source, [], [], [], removeData)
    const workbook = await text(saved.buffer, 'xl/workbook.xml')
    expect(workbook).not.toContain('name="Data"')
    expect(workbook).toContain('<x:sheet name="Other"')
  })

  it('deleting the last chart keeps a prefixed relationships part that still holds a hyperlink', async () => {
    const entries = new Map([
      [
        'xl/drawings/drawing1.xml',
        '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing">' +
          '<xdr:twoCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>' +
          '<xdr:to><xdr:col>2</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>2</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>' +
          '<xdr:pic><a:blip r:embed="rId8"/></xdr:pic><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>',
      ],
      [
        'xl/drawings/_rels/drawing1.xml.rels',
        `<Relationships xmlns="${PACKAGE_RELS}"><Relationship Id="rId8" Type="${OFFICE}/image" Target="../media/image1.png"/></Relationships>`,
      ],
      ['xl/media/image1.png', 'png'],
      [
        'xl/worksheets/sheet1.xml',
        `<worksheet xmlns:r="${OFFICE}"><sheetData/><hyperlinks><hyperlink ref="A1" r:id="rId6"/></hyperlinks><drawing r:id="rId5"/></worksheet>`,
      ],
      [
        'xl/worksheets/_rels/sheet1.xml.rels',
        `<!-- kept --><p:Relationships xmlns:p="${PACKAGE_RELS}">` +
          `<p:Relationship Id="rId5" Type="${OFFICE}/drawing" Target="../drawings/drawing1.xml"/>` +
          `<p:Relationship Id="rId6" Type="${OFFICE}/hyperlink" Target="https://example.com/" TargetMode="External"/>` +
          '</p:Relationships>',
      ],
      [
        '[Content_Types].xml',
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>',
      ],
    ])
    await applyVisualEdits(
      {
        paths: async () => [...entries.keys()],
        has: async (path) => entries.has(path),
        readText: async (path) => entries.get(path)!,
        write: (path, content) => void entries.set(path, content),
        add: (path, content) => void entries.set(path, content),
        addBinary: () => undefined,
        remove: (path) => void entries.delete(path),
      },
      [{ drawingPath: 'xl/drawings/drawing1.xml', drawingIndex: 0, remove: true }],
      new Set(),
    )
    expect(entries.has('xl/drawings/drawing1.xml')).toBe(false)
    const rels = entries.get('xl/worksheets/_rels/sheet1.xml.rels')
    expect(rels).toContain('Id="rId6"')
    expect(rels).not.toContain('Id="rId5"')
  })

  it('a duplicated sheet takes the renames made in the same save', async () => {
    const source = await reshaped(dropChain)
    const saved = await applyCellEditsToXlsx(source, [], [], [], {
      renames: [{ sheetName: 'Other', newName: 'Sales' }],
      additions: [{ name: 'Copy', sourceSheetName: 'Data' }],
      removals: [],
      order: ['Data', 'Sales', 'Copy'],
    })
    expect(await text(saved.buffer, 'xl/worksheets/sheet1.xml')).toContain('Sales!B9')
    const copy = await text(saved.buffer, 'xl/worksheets/sheet3.xml')
    expect(copy).toContain('Sales!B9')
    expect(copy).not.toContain('Other!B9')
  })

  it('a sheet list inside workbook extension data never redirects an edit', async () => {
    const source = await reshaped((parts) =>
      replaceIn(
        parts,
        'xl/workbook.xml',
        '</workbook>',
        '<extLst><ext uri="{00000000-0000-0000-0000-000000000000}">' +
          '<v:sheets xmlns:v="urn:vendor"><v:sheet name="Data" sheetId="123" r:id="rId2"/></v:sheets>' +
          '</ext></extLst></workbook>',
      ),
    )
    const saved = await applyCellEditsToXlsx(source, [editA1])
    expect(await text(saved.buffer, 'xl/worksheets/sheet1.xml')).toContain('<v>9</v>')
    expect(await text(saved.buffer, 'xl/worksheets/sheet2.xml')).not.toContain('<v>9</v>')
  })

  it('deleting a sheet keeps a picture another sheet names in other capitals', async () => {
    const source = await reshaped(
      (parts) =>
        replaceIn(
          parts,
          'xl/drawings/_rels/drawing2.xml.rels',
          '../media/image1.png',
          '../media/Image1.png',
        ),
      () => buildSatelliteSheetFixture({ sharedImage: true }),
    )
    const saved = await applyCellEditsToXlsx(source, [], [], [], {
      renames: [],
      additions: [],
      removals: ['Deco'],
      order: ['Keep'],
    })
    expect(saved.removedEntries).toContain('xl/drawings/drawing1.xml')
    expect(saved.removedEntries).not.toContain('xl/media/image1.png')
  })

  // OPC part names ignore case: two entries for one part are ambiguous and the save stops (workbook-parts.ts, Codex review 13)
  it('a part stored twice in different letter case refuses the save', async () => {
    const source = await reshaped((parts) => {
      parts.set('xl/worksheets/Sheet1.xml', parts.get('xl/worksheets/sheet2.xml')!)
    })
    await expect(applyCellEditsToXlsx(source, [editA1])).rejects.toThrow(
      /stored twice, in different letter case/,
    )
  })

  it('a chart stored with a literal percent escape follows a sheet rename', async () => {
    const chart = 'xl/charts/Q1%20Sales.xml'
    const source = await reshaped((parts) => {
      parts.set(chart, parts.get('xl/charts/chart1.xml')!)
      parts.delete('xl/charts/chart1.xml')
      replaceIn(
        parts,
        'xl/drawings/_rels/seriesDrawing.xml.rels',
        '../charts/chart1.xml',
        '../charts/Q1%20Sales.xml',
      )
    }, buildSheetsFixture)
    const saved = await applyCellEditsToXlsx(source, [], [], [], {
      renames: [{ sheetName: 'Data', newName: 'Sales' }],
      additions: [],
      removals: [],
      order: ['Sales', 'Other', 'My Sheet'],
    })
    expect(await text(saved.buffer, chart)).toContain('Sales!$A$1:$A$2')
  })

  it("editing a note's text never reads the content types", async () => {
    const { read, source } = await watched(await buildKitchenSinkFixture())
    const notes = [
      { sheetName: 'Data', notes: [{ row: 0, column: 1, author: 'fixture', text: 'changed' }] },
    ]
    await planCellEditsToXlsx(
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
      [],
      notes,
    )
    expect(read).not.toContain(TYPES)
  })

  it('deleting a sheet parses the content types once', async () => {
    const source = await buildSatelliteSheetFixture()
    const spy = vi.mocked(opc.readOverrides)
    spy.mockClear()
    await applyCellEditsToXlsx(source, [], [], [], {
      renames: [],
      additions: [],
      removals: ['Deco'],
      order: ['Keep'],
    })
    expect(spy).toHaveBeenCalledTimes(1)
  })
})

describe('part names compare without letter case', () => {
  it('a save never adds a part whose name differs from an existing one only in letter case', async () => {
    const source = await reshaped((parts) => {
      parts.delete('xl/styles.xml')
      replaceIn(parts, TYPES, /<Override PartName="\/xl\/styles.xml"[^>]*\/>/, '')
      replaceIn(parts, RELS, relationship(parts, 'rId3'), '')
      moveOther(parts, 'Styles.xml')
    })
    await expect(
      applyCellEditsToXlsx(source, [{ ...editA1, style: { bold: true } }]),
    ).rejects.toThrow(/letter case/)
  })

  it('a new sheet is never given the name of a part spelled with other capitals', async () => {
    const source = await reshaped((parts) => moveOther(parts, 'worksheets/Sheet2.xml'))
    const saved = await applyCellEditsToXlsx(source, [], [], [], {
      renames: [],
      additions: [{ name: 'New' }],
      removals: [],
      order: ['Data', 'Other', 'New'],
    })
    const names = Object.keys((await JSZip.loadAsync(saved.buffer)).files)
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(names.length)
  })
})

describe('single quotes', () => {
  it('a single-quoted sheet name is renamed along with the formulas that name it', async () => {
    const source = await reshaped((parts) =>
      replaceIn(parts, 'xl/workbook.xml', '<sheet name="Other"', "<sheet name='Other'"),
    )
    const saved = await applyCellEditsToXlsx(source, [], [], [], {
      renames: [{ sheetName: 'Other', newName: 'Sales' }],
      additions: [],
      removals: [],
      order: ['Data', 'Sales'],
    })
    const zip = await JSZip.loadAsync(saved.buffer)
    const workbook = await zip.file('xl/workbook.xml')!.async('text')
    expect(workbook).toContain('name="Sales"')
    expect(workbook).not.toMatch(/name=["']Other["']/)
    expect(await zip.file('xl/worksheets/sheet1.xml')!.async('text')).toContain('Sales!B9')
  })

  it('a sheet added next to single-quoted sheet ids gets an id of its own', async () => {
    const source = await reshaped((parts) => {
      replaceIn(parts, 'xl/workbook.xml', 'sheetId="1"', "sheetId='1'")
      replaceIn(parts, 'xl/workbook.xml', 'sheetId="2"', "sheetId='2'")
    })
    const saved = await applyCellEditsToXlsx(source, [], [], [], {
      renames: [{ sheetName: 'Other', newName: 'Sales' }],
      additions: [{ name: 'New' }],
      removals: [],
      order: ['Data', 'Sales', 'New'],
    })
    const workbook = await (
      await JSZip.loadAsync(saved.buffer)
    )
      .file('xl/workbook.xml')!
      .async('text')
    const ids = [...workbook.matchAll(/sheetId=["'](\d+)["']/g)].map((match) => match[1])
    expect(ids).toHaveLength(3)
    expect(new Set(ids).size).toBe(3)
  })

  it('the basic reader reads single-quoted sheet names', async () => {
    const source = await reshaped((parts) => {
      replaceIn(parts, 'xl/workbook.xml', 'name="Data" sheetId="1"', "name='Data' sheetId='1'")
      replaceIn(parts, 'xl/workbook.xml', 'name="Other" sheetId="2"', "name='Other' sheetId='2'")
    })
    const read = await readBasicWorkbook(source)
    expect(read.snapshot.sheets.map((sheet) => sheet.name)).toEqual(['Data', 'Other'])
  })

  it('an edit saves when the prefixed workbook relationships declare their prefix in single quotes', async () => {
    const source = await reshaped((parts) =>
      parts.set(
        RELS,
        parts
          .get(RELS)!
          .replace(
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
            "<pr:Relationships xmlns:pr='http://schemas.openxmlformats.org/package/2006/relationships'>",
          )
          .replaceAll('<Relationship ', '<pr:Relationship ')
          .replace('</Relationships>', '</pr:Relationships>'),
      ),
    )
    const saved = await applyCellEditsToXlsx(source, [editA1])
    const zip = await JSZip.loadAsync(saved.buffer)
    expect(await zip.file('xl/worksheets/sheet1.xml')!.async('text')).toContain('<v>9</v>')
  })
})

// build-26 coordinator decision: the workbook and its relationships fall back to the
// namespace-aware writers where they handle the part as written; only the worksheets the
// values pass reads stay exact (docs/spec/editors/spreadsheet.md, Canonical parts)
describe('a save that changes values keeps the workbook parts the writers handle', () => {
  const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
  const PACKAGE = 'http://schemas.openxmlformats.org/package/2006/relationships'
  const saveEdit = async (source: Buffer) => {
    const saved = await applyCellEditsToXlsx(source, [editA1])
    const zip = await JSZip.loadAsync(saved.buffer)
    const sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('text')
    expect(sheet).toContain('<v>9</v>')
    const workbook = await zip.file('xl/workbook.xml')!.async('text')
    expect(workbook).toMatch(/<(?:\w+:)?calcPr\b[^>]*fullCalcOnLoad="1"/)
    return { saved, zip, workbook }
  }

  it('a comment and a processing instruction in the workbook and its relationships', async () => {
    const source = await reshaped((parts) => {
      replaceIn(parts, 'xl/workbook.xml', '<sheets>', '<!-- <calcPr/> --><?app hint?><sheets>')
      replaceIn(
        parts,
        RELS,
        `<Relationships xmlns="${PACKAGE}">`,
        `<Relationships xmlns="${PACKAGE}"><?app hint?><!-- <Relationship Id="rId1" Target="nowhere.xml"/> -->`,
      )
    })
    const { saved, zip, workbook } = await saveEdit(source)
    expect(workbook).toContain('<!-- <calcPr/> --><?app hint?>')
    expect(saved.removedEntries).toEqual(['xl/calcChain.xml'])
    const rels = await zip.file(RELS)!.async('text')
    expect(rels).toContain('<!-- <Relationship Id="rId1" Target="nowhere.xml"/> -->')
    expect(rels).not.toContain('calcChain')
  })

  it('prefixed package relationships', async () => {
    const prefixed = (xml: string) =>
      xml
        .replace(`<Relationships xmlns="${PACKAGE}">`, `<p:Relationships xmlns:p="${PACKAGE}">`)
        .replace(/<Relationship\b/g, '<p:Relationship')
        .replace('</Relationships>', '</p:Relationships>')
    const source = await reshaped((parts) => {
      parts.set('_rels/.rels', prefixed(parts.get('_rels/.rels')!))
      parts.set(RELS, prefixed(parts.get(RELS)!))
    })
    const { saved } = await saveEdit(source)
    expect(saved.removedEntries).toEqual(['xl/calcChain.xml'])
  })

  it('defined names inside mc:AlternateContent', async () => {
    const name = '<definedName name="Total">Data!$A$1</definedName>'
    const held =
      `<definedNames><mc:AlternateContent xmlns:mc="${MC}"><mc:Choice Requires="x">${name}</mc:Choice>` +
      `<mc:Fallback>${name}</mc:Fallback></mc:AlternateContent></definedNames>`
    const source = await reshaped((parts) => {
      const workbook = parts.get('xl/workbook.xml')!
      parts.set(
        'xl/workbook.xml',
        workbook.includes('<definedNames')
          ? workbook.replace(/<definedNames>[\s\S]*?<\/definedNames>/, held)
          : workbook.replace('</sheets>', `</sheets>${held}`),
      )
    })
    const { workbook } = await saveEdit(source)
    expect(workbook.match(/name="Total"/g)).toHaveLength(2)
    expect(workbook).toContain(held)
  })
})
