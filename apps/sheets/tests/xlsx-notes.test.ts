// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { editWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { loadXlsxEngine } from './xlsx-wasm-engine'
import type { WorkbookFile } from '../src/shared/desktop-api'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import {
  createBufferEntrySource,
  planCellEditsToXlsx,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import type { SheetNoteState } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { buildEditFixture, buildKitchenSinkFixture } from './fixture-builder'

async function planNotes(noteStates: SheetNoteState[], fixture?: Buffer) {
  const source = await createBufferEntrySource(fixture ?? (await buildEditFixture()))
  return planCellEditsToXlsx(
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
    noteStates,
  )
}

const NOTES: SheetNoteState[] = [
  {
    sheetName: 'Data',
    notes: [
      { row: 0, column: 1, author: 'Reviewer', text: 'Tax inclusive <confirm>' },
      { row: 4, column: 0, author: '', text: 'second note' },
    ],
  },
]

async function kitchenSinkWithControlThenNote(): Promise<Buffer> {
  const zip = await JSZip.loadAsync(await buildKitchenSinkFixture())
  zip.file(
    'xl/drawings/vmlDrawing1.vml',
    '<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">' +
      '<v:shape id="_x0000_s1025" type="#_x0000_t201" style="position:absolute"/>' +
      '<v:shape id="_x0000_s1026" type="#_x0000_t202">' +
      '<x:ClientData ObjectType="Note"><x:Anchor>2, 15, 0, 2, 4, 15, 4, 2</x:Anchor>' +
      '<x:Row>0</x:Row><x:Column>1</x:Column></x:ClientData></v:shape>' +
      '</xml>',
  )
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

describe('note removal', () => {
  it('removes the note shape and keeps the self-closing control before it', async () => {
    const plan = await planNotes(
      [{ sheetName: 'Data', notes: [] }],
      await kitchenSinkWithControlThenNote(),
    )
    const vml = plan.replaced.get('xl/drawings/vmlDrawing1.vml')
    expect(vml).toBeDefined()
    expect(vml).toContain('<v:shape id="_x0000_s1025"')
    expect(vml).not.toContain('ObjectType="Note"')
  })
})

describe('threaded comments', () => {
  it('a thread and its replies follow the cell of its note', async () => {
    const zip = await JSZip.loadAsync(await buildEditFixture())
    const type = 'http://schemas.microsoft.com/office/2017/10/relationships/threadedComment'
    const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
    zip.file(
      'xl/worksheets/_rels/sheet1.xml.rels',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        `<Relationship Id="rId9" Type="${type}" Target="../threadedComments/threadedComment1.xml"/>` +
        `<Relationship Id="rId8" Type="${office}/comments" Target="../comments1.xml"/>` +
        '</Relationships>',
    )
    zip.file(
      'xl/threadedComments/threadedComment1.xml',
      '<ThreadedComments xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments">' +
        '<threadedComment ref="A1" id="{AA}"><text>first</text></threadedComment>' +
        '<threadedComment ref="A1" id="{BB}" parentId="{AA}"><text>reply</text></threadedComment>' +
        '<threadedComment ref="C3" id="{CC}"><text>stays</text></threadedComment></ThreadedComments>',
    )
    zip.file(
      'xl/comments1.xml',
      '<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><authors>' +
        '<author>tc={AA}</author><author>tc={CC}</author></authors><commentList>' +
        '<comment ref="A1" authorId="0"><text><t>first</t></text></comment>' +
        '<comment ref="C3" authorId="1"><text><t>stays</t></text></comment></commentList></comments>',
    )
    const notes = [
      { row: 6, column: 1, author: 'tc={AA}', text: 'first' },
      { row: 2, column: 2, author: 'tc={CC}', text: 'stays' },
    ]
    const plan = await planNotes(
      [{ sheetName: 'Data', notes }],
      await zip.generateAsync({ type: 'nodebuffer' }),
    )
    const threads = plan.replaced.get('xl/threadedComments/threadedComment1.xml')
    expect(
      [...(threads ?? '').matchAll(/ref="([^"]*)" id="([^"]*)"/g)].map((m) => [m[1], m[2]]),
    ).toEqual([
      ['B7', '{AA}'],
      ['B7', '{BB}'],
      ['C3', '{CC}'],
    ])
  })
})

describe('note snapshots', () => {
  it('creates the comments part with authors, refs, and escaped text', async () => {
    const plan = await planNotes(NOTES)
    const comments = [...plan.added.entries()].find(([path]) => /xl\/comments\d+\.xml/.test(path))
    expect(comments).toBeDefined()
    const xml = comments![1]
    expect(xml).toContain('<author>Reviewer</author>')
    expect(xml).toContain('<comment ref="B1" authorId="0">')
    expect(xml).toContain('Tax inclusive &lt;confirm&gt;')
    expect(xml).toContain('<comment ref="A5" authorId="1">')
  })

  it('encodes XML-forbidden controls in note text and authors', async () => {
    const plan = await planNotes([
      {
        sheetName: 'Data',
        notes: [{ row: 0, column: 0, author: 'A\u0001B', text: 'C\u000bD' }],
      },
    ])
    const comments = [...plan.added.entries()].find(([path]) => /xl\/comments\d+\.xml/.test(path))
    const xml = comments![1]
    expect(xml).toContain('<author>A_x0001_B</author>')
    expect(xml).toContain('C_x000B_D')
    expect(xml).not.toContain('\u0001')
    expect(xml).not.toContain('\u000b')
  })

  it('creates the VML drawing with one Note shape per comment', async () => {
    const plan = await planNotes(NOTES)
    const vml = [...plan.added.entries()].find(([path]) =>
      /xl\/drawings\/vmlDrawing\d+\.vml/.test(path),
    )
    expect(vml).toBeDefined()
    expect(vml![1].match(/ObjectType="Note"/g)).toHaveLength(2)
    expect(vml![1]).toContain('<x:Row>0</x:Row><x:Column>1</x:Column>')
    expect(vml![1]).toContain('<x:Row>4</x:Row><x:Column>0</x:Column>')
  })

  it('registers rels, content types, and the legacyDrawing element', async () => {
    const plan = await planNotes(NOTES)
    const rels =
      plan.replaced.get('xl/worksheets/_rels/sheet1.xml.rels') ??
      plan.added.get('xl/worksheets/_rels/sheet1.xml.rels')
    expect(rels).toContain('relationships/comments')
    expect(rels).toContain('relationships/vmlDrawing')
    const contentTypes = plan.replaced.get('[Content_Types].xml')
    expect(contentTypes).toContain('spreadsheetml.comments+xml')
    expect(contentTypes).toContain('Extension="vml"')
    const worksheet = plan.replaced.get('xl/worksheets/sheet1.xml')
    expect(worksheet).toContain('<legacyDrawing r:id="')
  })

  it('allocates a relationship id without spreading a large id set', async () => {
    const zip = await JSZip.loadAsync(await buildEditFixture())
    const relationships = Array.from(
      { length: 130_000 },
      (_, index) =>
        `<Relationship Id="rId${index + 1}" Type="https://example.test/relationship" Target="part${index + 1}"/>`,
    ).join('')
    zip.file(
      'xl/worksheets/_rels/sheet1.xml.rels',
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relationships}</Relationships>`,
    )
    const fixture = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
    const plan = await planNotes(NOTES, fixture)
    const rels =
      plan.replaced.get('xl/worksheets/_rels/sheet1.xml.rels') ??
      plan.added.get('xl/worksheets/_rels/sheet1.xml.rels')
    expect(rels).toContain('Id="rId130001"')
  })

  it('starts new note shape ids after the ids the part already holds', async () => {
    const plan = await planNotes(NOTES, await buildKitchenSinkFixture())
    const vml =
      plan.replaced.get('xl/drawings/vmlDrawing1.vml') ??
      plan.added.get('xl/drawings/vmlDrawing1.vml')
    expect(vml).toBeDefined()
    const ids = [...vml!.matchAll(/id="_x0000_s(\d+)"/g)].map((match) => match[1])
    expect(ids).toHaveLength(3)
    expect(new Set(ids).size).toBe(ids.length)
  })

  describe('of a file made in Excel', () => {
    const bold =
      '<r><rPr><b/><sz val="9"/></rPr><t>Ann &amp; "Co":</t></r><r><t xml:space="preserve"> check</t></r>'
    // Excel writes each of these on a line of its own
    const shape = (id: number, anchor: string, row: number, column: number) =>
      `<v:shape id="_x0000_s${id}" type="#_x0000_t202" style="width:300pt" fillcolor="infoBackground">\n <x:ClientData ObjectType="Note">\n  <x:Anchor>${anchor}</x:Anchor>\n  <x:Visible/>\n  <x:Row>${row}</x:Row>\n  <x:Column>${column}</x:Column>\n </x:ClientData></v:shape>`
    const excelNotes = async (notes: SheetNoteState['notes']) => {
      const zip = await JSZip.loadAsync(await buildKitchenSinkFixture())
      const comments = zip.file(/comments1\.xml$/)[0]!.name
      zip.file(
        comments,
        '<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><authors><author>Ann</author><author>Ben</author></authors><commentList>' +
          `<comment ref="B1" authorId="1" shapeId="0"><text>${bold}</text></comment>` +
          '<comment ref="A5" authorId="0"><text><t>second</t></text></comment></commentList></comments>',
      )
      zip.file(
        'xl/drawings/vmlDrawing1.vml',
        '<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">' +
          shape(1025, '\n   2, 15, 0, 2, 9, 15, 12, 2', 0, 1) +
          shape(1026, '1, 15, 4, 2, 3, 15, 8, 2', 4, 0) +
          '</xml>',
      )
      const plan = await planNotes(
        [{ sheetName: 'Data', notes }],
        await zip.generateAsync({ type: 'nodebuffer' }),
      )
      return {
        comments: plan.replaced.get(comments)!,
        vml: plan.replaced.get('xl/drawings/vmlDrawing1.vml')!,
      }
    }
    const first = { author: 'Ben', text: 'Ann & "Co": check' }

    it('notes that only moved keep their fonts, their box and that they are shown', async () => {
      const { comments, vml } = await excelNotes([
        { row: 4, column: 0, ...first },
        { row: 7, column: 0, author: 'Ann', text: 'second' },
      ])
      expect(comments).toContain(
        `<comment ref="A5" authorId="1" shapeId="0"><text>${bold}</text></comment>` +
          '<comment ref="A8" authorId="0"><text><t>second</t></text></comment>',
      )
      expect(vml).toContain(shape(1025, '1, 15, 4, 2, 8, 15, 16, 2', 4, 0))
      expect(vml).toContain(shape(1026, '1, 15, 7, 2, 3, 15, 11, 2', 7, 0))
    })

    it('a removed note goes with its box and leaves the other one as it was', async () => {
      const { comments, vml } = await excelNotes([{ row: 0, column: 1, ...first }])
      expect(comments).toContain(`<text>${bold}</text></comment></commentList>`)
      expect(vml).toContain(shape(1025, '\n   2, 15, 0, 2, 9, 15, 12, 2', 0, 1))
      expect(vml).not.toContain('_x0000_s1026')
    })

    it('an edited note is saved with its new text and leaves the other one as it was', async () => {
      const { comments, vml } = await excelNotes([
        { row: 0, column: 1, ...first },
        { row: 4, column: 0, author: 'Ann', text: 'edited' },
      ])
      expect(comments).toContain('edited</t>')
      expect(comments).not.toContain('second')
      expect(comments).toMatch(/<author>Ben<\/author><author>Ann<\/author>/)
      expect(comments).toContain(
        `<comment ref="B1" authorId="0" shapeId="0"><text>${bold}</text></comment>`,
      )
      expect(vml.match(/ObjectType="Note"/g)).toHaveLength(2)
      expect(vml).toContain(shape(1025, '\n   2, 15, 0, 2, 9, 15, 12, 2', 0, 1))
      expect(vml).toContain(shape(1026, '1, 15, 4, 2, 3, 15, 8, 2', 4, 0))
    })

    it('a note a sort moved keeps its fonts and its box beside an edited one, and a copy has none', async () => {
      const { comments, vml } = await excelNotes([
        { row: 4, column: 0, ...first },
        { row: 0, column: 1, author: 'Ann', text: 'edited' },
        { row: 6, column: 1, ...first },
      ])
      expect(comments).toContain(
        `<comment ref="A5" authorId="0" shapeId="0"><text>${bold}</text></comment>`,
      )
      expect(comments.match(/<b\/>/g)).toHaveLength(1)
      expect(vml).toContain(shape(1025, '1, 15, 4, 2, 8, 15, 16, 2', 4, 0))
      expect(vml.match(/infoBackground/g)).toHaveLength(1)
    })

    it('a new note leaves the others as they were and gets a box of its own', async () => {
      const { comments, vml } = await excelNotes([
        { row: 0, column: 1, ...first },
        { row: 4, column: 0, author: 'Ann', text: 'second' },
        { row: 6, column: 2, author: 'Eve', text: 'new' },
      ])
      expect(comments).toContain(`<text>${bold}</text></comment>`)
      expect(comments).toContain('<text><t>second</t></text></comment>')
      expect(comments).toContain('new</t>')
      expect(vml).toContain(shape(1025, '\n   2, 15, 0, 2, 9, 15, 12, 2', 0, 1))
      expect(vml).toContain(shape(1026, '1, 15, 4, 2, 3, 15, 8, 2', 4, 0))
      const ids = [...vml.matchAll(/<v:shape id="([^"]*)"/g)].map((match) => match[1])
      expect(new Set(ids).size).toBe(3)
    })
  })

  it('is a no-op when clearing notes on a sheet that never had any', async () => {
    const plan = await planNotes([{ sheetName: 'Data', notes: [] }])
    expect([...plan.added.keys()].some((path) => path.includes('comments'))).toBe(false)
    expect(plan.replaced.has('xl/worksheets/sheet1.xml')).toBe(false)
  })
})

/// A workbook Excel wrote where B1's note carries a picture — the shape
/// genealogy charts and old-photo sheets put in a popup. The picture lives in
/// `xl/media`, and the shape paints it as a frame fill that reaches it through
/// the VML part's own rels. Older producers hang the same relationship on a
/// `v:imagedata` child instead; WPS writes an empty one on every note.
async function workbookWithPictureNote(
  notePicture: string = '<v:fill o:relid="rId1" o:title="photo.png" recolor="t" rotate="t" type="frame"/>',
): Promise<Buffer> {
  const zip = await JSZip.loadAsync(await buildKitchenSinkFixture())
  zip.file(
    'xl/drawings/vmlDrawing1.vml',
    '<xml xmlns:v="urn:schemas-microsoft-com:vml"' +
      ' xmlns:o="urn:schemas-microsoft-com:office:office"' +
      ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"' +
      ' xmlns:x="urn:schemas-microsoft-com:office:excel">' +
      '<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202"' +
      ' path="m,l,21600r21600,l21600,xe">' +
      '<v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/>' +
      '</v:shapetype>' +
      '<v:shape id="_x0000_s1025" type="#_x0000_t202"' +
      ' style="position:absolute;width:96pt;height:79.5pt;visibility:hidden"' +
      ' o:insetmode="auto">' +
      notePicture +
      '<x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/>' +
      '<x:Anchor>2, 15, 0, 2, 4, 15, 3, 2</x:Anchor>' +
      '<x:AutoFill>False</x:AutoFill>' +
      '<x:Row>0</x:Row><x:Column>1</x:Column></x:ClientData></v:shape>' +
      '</xml>',
  )
  zip.file(
    'xl/drawings/_rels/vmlDrawing1.vml.rels',
    '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1"' +
      ' Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"' +
      ' Target="../media/image1.png"/></Relationships>',
  )
  zip.file('xl/media/image1.png', Buffer.from('89504e470d0a1a0a', 'hex'))
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

describe('note pictures', () => {
  it('Undo restores the picture note and its box while the copy keeps its replacement', async ({
    onTestFinished,
  }) => {
    const client = new XlsxWorkerClient({
      workerFactory: () => new InProcessWorker() as unknown as Worker,
    })
    const f = await editWorkbook(client, new Uint8Array(await workbookWithPictureNote()))
    f.workbook.getWorkbook().removeSheet('total')
    onTestFinished(() => {
      f.dispose()
      client.dispose()
    })
    await f.runOps([{ op: 'duplicate_sheet', sheetId: 'data', name: 'Copy' }])
    const copy = f.workbook.getSheetByName('Copy')!.getSheetId()
    const set = (sheetId: string, text: string | null) =>
      f.runOps([{ op: 'set_note', sheetId, address: 'B1', text }])
    await set(copy, null)
    await set(copy, 'replacement')
    await set('data', null)
    expect(f.worksheet.getNotes()).toHaveLength(0)
    await f.command('univer.command.undo')
    const { bytes, parts } = await f.saved()
    const engine = await loadXlsxEngine()
    const book = engine.open(bytes, 'notes.xlsx', 'en', undefined) as WorkbookFile
    const [original, replaced] = book.sheets.map((sheet) => sheet.comments[0]!)
    expect(original).toMatchObject({ text: 'note', image: expect.anything() })
    expect(replaced!.text).toBe('replacement')
    expect(replaced!.image).toBeUndefined()
    expect(parts['xl/drawings/vmlDrawing1.vml']).toContain('height:79.5pt')
    expect(parts['xl/drawings/vmlDrawing2.vml']).not.toContain('height:79.5pt')
  })

  it('keeps the picture a note was carrying when the note is rewritten', async () => {
    // Editing anything else in the sheet and saving must not quietly empty a
    // popup the user had put a photograph in.
    const plan = await planNotes(NOTES, await workbookWithPictureNote())
    const vml =
      plan.replaced.get('xl/drawings/vmlDrawing1.vml') ??
      plan.added.get('xl/drawings/vmlDrawing1.vml')
    expect(vml).toBeDefined()
    // the picture rides on the rebuilt shape as the frame fill it came in as
    expect(vml).toContain(
      '<v:fill o:relid="rId1" o:title="photo.png" recolor="t" rotate="t" type="frame"/>',
    )
  })

  it('a picture goes with its note when a sort moves it, and a new note in its cell has none', async () => {
    const notes = [
      { row: 4, column: 0, author: 'fixture', text: 'note' },
      { row: 0, column: 1, author: 'fixture', text: 'new here' },
    ]
    const plan = await planNotes([{ sheetName: 'Data', notes }], await workbookWithPictureNote())
    const shapes = plan.replaced.get('xl/drawings/vmlDrawing1.vml')!.split('<v:shape ').slice(1)
    const withPicture = shapes.filter((shape) => shape.includes('type="frame"'))
    expect(withPicture).toHaveLength(1)
    expect(withPicture[0]).toContain('<x:Row>4</x:Row><x:Column>0</x:Column>')
  })

  it('a new note in a deleted one’s cell has a box of its own, an edited one keeps its box', async () => {
    const boxOf = async (change: { text: string; picture?: null }) => {
      const notes = [{ row: 0, column: 1, author: 'fixture', ...change }]
      const plan = await planNotes([{ sheetName: 'Data', notes }], await workbookWithPictureNote())
      return plan.replaced.get('xl/drawings/vmlDrawing1.vml')!
    }
    expect(await boxOf({ text: 'note', picture: null })).not.toContain('type="frame"')
    expect(await boxOf({ text: 'edited' })).toContain('type="frame"')
  })

  it('reads back a picture an older producer hung on v:imagedata', async () => {
    const plan = await planNotes(
      NOTES,
      await workbookWithPictureNote('<v:imagedata r:id="rId1" o:relid="rId1"/>'),
    )
    const vml =
      plan.replaced.get('xl/drawings/vmlDrawing1.vml') ??
      plan.added.get('xl/drawings/vmlDrawing1.vml')
    expect(vml).toContain('<v:imagedata r:id="rId1" o:relid="rId1"/>')
  })

  it('an imagedata placeholder without a relationship is no picture', async () => {
    // WPS writes an empty <v:imagedata> on every note; nothing may grow a
    // picture from it.
    const plan = await planNotes(NOTES, await workbookWithPictureNote('<v:imagedata o:title=""/>'))
    const vml =
      plan.replaced.get('xl/drawings/vmlDrawing1.vml') ??
      plan.added.get('xl/drawings/vmlDrawing1.vml')
    expect(vml).not.toContain('type="frame"')
    expect(vml).not.toContain('relid=')
  })

  it('leaves the VML relationships and the media part alone', async () => {
    const plan = await planNotes(NOTES, await workbookWithPictureNote())
    const rels = [...plan.replaced.entries(), ...plan.added.entries()].filter(([path]) =>
      path.endsWith('vmlDrawing1.vml.rels'),
    )
    expect(rels).toHaveLength(0)
    expect(
      [...plan.replaced.keys(), ...plan.added.keys()].some((path) => path.startsWith('xl/media/')),
    ).toBe(false)
  })

  it('does not hand a picture to a note that never had one', async () => {
    // A5 is a new note in the same sheet; it must not inherit B1's image.
    const plan = await planNotes(NOTES, await workbookWithPictureNote())
    const vml =
      plan.replaced.get('xl/drawings/vmlDrawing1.vml') ??
      plan.added.get('xl/drawings/vmlDrawing1.vml')
    const shapes = vml!.split('<v:shape ').slice(1)
    const withPicture = shapes.filter((shape) => shape.includes('type="frame"'))
    expect(withPicture).toHaveLength(1)
    expect(withPicture[0]).toContain('<x:Row>0</x:Row><x:Column>1</x:Column>')
    // the yellow fill is painted behind the picture and would hide it
    expect(withPicture[0]).not.toContain('fillcolor')
    expect(shapes.filter((shape) => shape.includes('fillcolor'))).toHaveLength(1)
  })
})
