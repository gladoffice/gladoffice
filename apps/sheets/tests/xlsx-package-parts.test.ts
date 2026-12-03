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
import * as opc from '@gladoffice/ooxml-repair/opc'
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
  return { ...actual, readRelationships: vi.fn(actual.readRelationships) }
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

  it('deleting a sheet a worksheet in a mis-cased folder references is refused', async () => {
    const source = await reshaped((parts) => moveOther(parts, 'WorkSheets/sheet2.xml'))
    await expect(applyCellEditsToXlsx(source, [], [], [], removeData)).rejects.toThrow(
      /reference "Data"/,
    )
  })

  it('deleting a sheet a worksheet its relationship names in another letter case references is refused', async () => {
    const source = await reshaped((parts) => {
      dropChain(parts)
      moveOther(parts, 'calcchain.xml')
      replaceIn(parts, RELS, 'Target="calcchain.xml"', 'Target="calcChain.xml"')
    })
    await expect(applyCellEditsToXlsx(source, [], [], [], removeData)).rejects.toThrow(
      /reference "Data"/,
    )
  })

  it('worksheet lookups parse the workbook relationships once per save', async () => {
    const source = await reshaped(dropChain)
    const relsText = (await (await createBufferEntrySource(source)).readText(RELS)) as string
    const parses = async (edits: (typeof editA1)[]) => {
      const spy = vi.mocked(opc.readRelationships)
      spy.mockClear()
      await applyCellEditsToXlsx(source, edits)
      return spy.mock.calls.filter(([xml]) => xml === relsText).length
    }
    const one = await parses([editA1])
    expect(await parses([editA1, { ...editA1, sheetName: 'Other' }])).toBe(one)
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
