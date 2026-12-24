// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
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
    zip.file(
      'xl/worksheets/_rels/sheet1.xml.rels',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        `<Relationship Id="rId9" Type="${type}" Target="../threadedComments/threadedComment1.xml"/>` +
        '</Relationships>',
    )
    zip.file(
      'xl/threadedComments/threadedComment1.xml',
      '<ThreadedComments xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments">' +
        '<threadedComment ref="A1" id="{AA}"><text>first</text></threadedComment>' +
        '<threadedComment ref="A1" id="{BB}" parentId="{AA}"><text>reply</text></threadedComment>' +
        '<threadedComment ref="C3" id="{CC}"><text>stays</text></threadedComment></ThreadedComments>',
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
      expect(vml).toContain(shape(1025, '2, 15, 0, 2, 9, 15, 12, 2', 0, 1))
      expect(vml).not.toContain('_x0000_s1026')
    })

    it('an edited note is saved with its new text', async () => {
      const { comments, vml } = await excelNotes([
        { row: 0, column: 1, ...first },
        { row: 4, column: 0, author: 'Ann', text: 'edited' },
      ])
      expect(comments).toContain('edited</t>')
      expect(comments).not.toContain('second')
      expect(vml.match(/ObjectType="Note"/g)).toHaveLength(2)
    })
  })

  it('is a no-op when clearing notes on a sheet that never had any', async () => {
    const plan = await planNotes([{ sheetName: 'Data', notes: [] }])
    expect([...plan.added.keys()].some((path) => path.includes('comments'))).toBe(false)
    expect(plan.replaced.has('xl/worksheets/sheet1.xml')).toBe(false)
  })
})
