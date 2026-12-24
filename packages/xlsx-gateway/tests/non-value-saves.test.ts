// SPDX-License-Identifier: Apache-2.0
// A save refuses a part only when it writes a cell value or formula, so the values pass
// must read that part exactly (docs/spec/editors/spreadsheet.md, Canonical parts). A plain
// save and a format-only save go through the namespace-aware writers, as before the
// canonical reader; a part stored twice in different letter case refuses every save.
import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { formulaResultsRemoved, SAVE_OPERATIONS } from '../src/gateway/formula-results'
import {
  applyCellEditsToXlsx,
  createBufferEntrySource,
  type CellEdit,
} from '../src/gateway/xlsx-gateway'
import { FORMAT_ONLY_STRUCTURE } from '../src/gateway/xlsx-gateway'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006/relationships'
const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
const X14 = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main'

const ROWS = '<row r="1"><c r="A1"><v>1</v></c><c r="B1"><f>A1*2</f><v>2</v></c></row>'
const SHEET = `<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><sheetData>${ROWS}</sheetData></worksheet>`
const WORKBOOK_RELS =
  `<Relationships xmlns="${PACKAGE}">` +
  `<Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/>` +
  `<Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/>` +
  '</Relationships>'
const PACKAGE_RELS = `<Relationships xmlns="${PACKAGE}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`

function parts(): Map<string, string> {
  return new Map([
    [
      '[Content_Types].xml',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        '</Types>',
    ],
    ['_rels/.rels', PACKAGE_RELS],
    [
      'xl/workbook.xml',
      `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ],
    ['xl/_rels/workbook.xml.rels', WORKBOOK_RELS],
    ['xl/worksheets/sheet1.xml', SHEET],
    [
      'xl/styles.xml',
      `<styleSheet xmlns="${MAIN}"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>` +
        '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>' +
        '</styleSheet>',
    ],
  ])
}

async function packageOf(change: (parts: Map<string, string>) => void): Promise<Buffer> {
  const all = parts()
  change(all)
  const zip = new JSZip()
  for (const [name, text] of all) zip.file(name, text)
  return Buffer.from(await zip.generateAsync({ type: 'uint8array' }))
}

const plain: CellEdit[] = []
const bold: CellEdit[] = [
  {
    sheetName: 'Data',
    row: 0,
    column: 0,
    writeValue: false,
    cell: { value: 1 },
    style: { bold: true },
  },
]
const value: CellEdit[] = [
  { sheetName: 'Data', row: 0, column: 0, writeValue: true, cell: { value: 9 } },
]

/** a save as the editor and the CLI make it: the planner, then the values pass when it changes values */
async function save(source: Buffer, edits: readonly CellEdit[]) {
  const saved = await applyCellEditsToXlsx(source, edits)
  if (edits.some((edit) => edit.writeValue))
    await formulaResultsRemoved(
      await createBufferEntrySource(saved.buffer),
      await createBufferEntrySource(source),
    )
  return saved
}

const CASES: Record<string, (parts: Map<string, string>) => void> = {
  'a prefixed worksheet': (all) =>
    all.set(
      'xl/worksheets/sheet1.xml',
      `<x:worksheet xmlns:x="${MAIN}" xmlns:r="${REL}"><x:sheetData>${ROWS.replace(/<(\/?)(row|c|v|f)\b/g, '<$1x:$2')}</x:sheetData></x:worksheet>`,
    ),
  'a formula1 inside mc:AlternateContent in the worksheet': (all) =>
    all.set(
      'xl/worksheets/sheet1.xml',
      SHEET.replace(
        '</worksheet>',
        `<mc:AlternateContent xmlns:mc="${MC}"><mc:Choice xmlns:x14="${X14}" Requires="x14">` +
          '<x14:dataValidations count="1"><x14:dataValidation type="list"><x14:formula1><xm:f xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">$A$1:$A$2</xm:f></x14:formula1><xm:sqref xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">C1</xm:sqref></x14:dataValidation></x14:dataValidations>' +
          '</mc:Choice><mc:Fallback><dataValidations count="1"><dataValidation type="list" sqref="C1"><formula1>$A$1:$A$2</formula1></dataValidation></dataValidations></mc:Fallback></mc:AlternateContent></worksheet>',
      ),
    ),
  'a comment in the worksheet': (all) =>
    all.set('xl/worksheets/sheet1.xml', SHEET.replace('<sheetData>', '<!-- kept --><sheetData>')),
  'a workbook relationship target that names no part': (all) =>
    all.set(
      'xl/_rels/workbook.xml.rels',
      WORKBOOK_RELS.replace(
        '</Relationships>',
        `<Relationship Id="rId3" Type="${REL}/theme" Target="theme/theme1.xml/../../../../1.txt"/></Relationships>`,
      ),
    ),
  'package relationships that name no workbook': (all) =>
    all.set('_rels/.rels', `<Relationships xmlns="${PACKAGE}"></Relationships>`),
}

describe('what the file tells of its content as last saved', () => {
  it('a changed save drops the thumbnail, the title lists and the folder path, a plain one none', async () => {
    const source = readFileSync(
      new URL('../../ooxml-repair/tests/fixtures/old-content.xlsx', import.meta.url),
    )
    const on = (edits: CellEdit[]) => edits.map((edit) => ({ ...edit, sheetName: 'Visible' }))
    const text = async (bytes: Buffer) => {
      const { files } = await JSZip.loadAsync(bytes)
      return (await Promise.all(Object.values(files).map((f) => f.async('string')))).join('\n')
    }
    const kept = await text((await save(source, plain)).buffer)
    for (const edits of [bold, value]) {
      const saved = await save(source, on(edits))
      const out = await text(saved.buffer)
      expect(out).toContain('<Company>Acme Corp</Company>')
      expect(saved.removedEntries).toContain('docProps/thumbnail.jpeg')
      for (const old of ['OLD-THUMBNAIL', 'OLD-TITLE', 'OLD-LINK', 'jane.doe', 'absPath']) {
        expect(kept, old).toContain(old)
        expect(out, old).not.toContain(old)
      }
    }
  })
})

describe('a save refuses a part only when it writes values', () => {
  for (const [name, change] of Object.entries(CASES)) {
    describe(name, () => {
      it('a plain save goes through', async () => {
        const source = await packageOf(change)
        await expect(save(source, plain)).resolves.toBeDefined()
      })

      it('a bold A1 saves, the value kept', async () => {
        const source = await packageOf(change)
        const saved = await save(source, bold)
        const sheet = await (
          await JSZip.loadAsync(saved.buffer)
        )
          .file('xl/worksheets/sheet1.xml')!
          .async('text')
        expect(sheet).toMatch(/<(?:x:)?c r="A1" s="1"/)
        expect(sheet).toMatch(/<(?:x:)?v>1<\/(?:x:)?v>/)
      })

      it('a value edit refuses', async () => {
        const source = await packageOf(change)
        await expect(save(source, value)).rejects.toThrow(/can't safely rewrite|could not be saved/)
      })
    })
  }

  it('a part stored twice in different letter case refuses even a plain save', async () => {
    const source = await packageOf((all) =>
      all.set('xl/worksheets/Sheet1.xml', all.get('xl/worksheets/sheet1.xml')!),
    )
    await expect(save(source, plain)).rejects.toThrow(/stored twice, in different letter case/)
    await expect(save(source, bold)).rejects.toThrow(/stored twice, in different letter case/)
  })
})

it('the planner counts as format-only the row and column operations the one classifier does', () => {
  const structure = [
    'insert-rows',
    'remove-rows',
    'insert-cols',
    'remove-cols',
    'move-rows',
    'merge-cells',
    'unmerge-cells',
    'set-row-size',
    'set-col-size',
    'set-rows-hidden',
    'set-cols-hidden',
    'set-col-style',
    'set-rows-outline',
    'set-cols-outline',
  ] as const
  for (const kind of structure)
    expect(FORMAT_ONLY_STRUCTURE.has(kind), kind).toBe(SAVE_OPERATIONS[kind] === 'format')
})

// a sheet plan changes values when it renames, adds, removes or reorders sheets (3D
// references and names read the tab order); hiding or showing a sheet does not
describe('a sheet plan', () => {
  /** two sheets, the package relationships naming no workbook (a strict save refuses it) */
  const twoSheets = () =>
    packageOf((all) => {
      CASES['package relationships that name no workbook']!(all)
      all.set(
        'xl/workbook.xml',
        all
          .get('xl/workbook.xml')!
          .replace('</sheets>', '<sheet name="Other" sheetId="2" r:id="rId4"/></sheets>'),
      )
      all.set(
        'xl/_rels/workbook.xml.rels',
        WORKBOOK_RELS.replace(
          '</Relationships>',
          `<Relationship Id="rId4" Type="${REL}/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`,
        ),
      )
      all.set('xl/worksheets/sheet2.xml', SHEET)
    })
  const plan = (order: string[]) => ({
    renames: [],
    additions: [],
    removals: [],
    order,
    hiddenChanges: [{ sheetName: 'Other', hidden: true }],
  })

  it('that only hides a sheet, the tab order as it was, saves as the writers always did', async () => {
    const saved = await applyCellEditsToXlsx(await twoSheets(), [], [], [], plan(['Data', 'Other']))
    const workbook = await (
      await JSZip.loadAsync(saved.buffer)
    )
      .file('xl/workbook.xml')!
      .async('text')
    expect(workbook).toContain('<sheet state="hidden" name="Other"')
  })

  it('that reorders the sheets reads the package strictly and refuses it', async () => {
    await expect(
      applyCellEditsToXlsx(await twoSheets(), [], [], [], plan(['Other', 'Data'])),
    ).rejects.toThrow(/names no workbook/)
  })
})
