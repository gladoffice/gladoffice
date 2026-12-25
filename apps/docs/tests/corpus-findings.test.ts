// SPDX-License-Identifier: Apache-2.0
// Minimal cases for what the docx corpus sweep (corpus-roundtrip.test.ts) found.
import { describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import JSZip from 'jszip'
import { parseDocx, readSections, saveDocx } from '@gladoffice/docx-engine'
import {
  buildDocx,
  type BuildDocxOptions,
} from '../../../packages/docx-engine/tests/helpers/build-docx'
import {
  blocksToPmDoc,
  pmDocOptions,
  pmDocToSavePlan,
  type PmNode,
} from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { applyParagraphDraft, paragraphDraft } from '../src/renderer/paragraph-dialog-model'

const MC = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'
const WPS = 'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'

/** a full-width black rule drawn as an inline DrawingML rectangle (no text, no picture) */
const RULE_RUN =
  `<w:r><mc:AlternateContent ${MC}><mc:Choice Requires="wps"><w:drawing>` +
  '<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="6053328" cy="18288"/>' +
  '<wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="1" name="Rectangle 1"/><wp:cNvGraphicFramePr/>' +
  '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">' +
  `<wps:wsp ${WPS}><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="6053328" cy="18288"/></a:xfrm>` +
  '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="000000"/></a:solidFill></wps:spPr>' +
  '<wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></mc:Choice><mc:Fallback/>' +
  '</mc:AlternateContent></w:r>'

async function open(bodyXml: string, options: Omit<BuildDocxOptions, 'bodyXml'> = {}) {
  const parsed = await parseDocx(await buildDocx({ ...options, bodyXml }))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editor.commands.setContent(
    blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed)) as never,
  )
  const save = async () => {
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    const bytes = await saveDocx(parsed, plan.saveBlocks)
    const xml = (
      await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
    ).replace(/ w14:paraId="[0-9A-F]{8}"/g, '')
    return { changed: plan.changedCount, xml, bytes }
  }
  /** types `text` before the first occurrence of `before` in the document */
  const typeBefore = (before: string, text: string) => {
    let at = -1
    editor.state.doc.descendants((node, pos) => {
      if (at < 0 && node.isTextblock && node.textContent.includes(before))
        at = pos + 1 + node.textContent.indexOf(before)
      return at < 0
    })
    editor.view.dispatch(editor.state.tr.insertText(text, at))
  }
  return { editor, save, typeBefore }
}

/** the text of every w:t, in order */
const wText = (xml: string) =>
  [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('')

describe('docx corpus findings', () => {
  it('opening a document with unlinked VML image data keeps the drawing on save', async () => {
    const pict =
      '<w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml" style="width:24pt;height:12pt"><v:imagedata croptop="1f"/></v:shape></w:pict>'
    const { editor, save, typeBefore } = await open(
      `<w:p><w:r>${pict}</w:r></w:p><w:p><w:r><w:t>Tail</w:t></w:r></w:p>`,
    )
    try {
      expect(editor.state.doc.textContent).toContain('Tail')
      typeBefore('Tail', 'X')
      const { xml } = await save()
      expect(xml).toContain(pict)
      expect(xml).toContain('XTail')
    } finally {
      editor.destroy()
    }
  })

  it('typing beside a literal numeric character reference keeps its spelling', async () => {
    const { editor, save, typeBefore } = await open(
      '<w:p><w:r><w:t>Type &amp;#160; or &#x2713;</w:t></w:r></w:p>',
    )
    try {
      expect(editor.state.doc.textContent).toBe('Type &#160; or ✓')
      typeBefore('Type', 'X')
      const { bytes } = await save()
      expect((await parseDocx(bytes)).blocks[0].runs?.[0].text).toBe('XType &#160; or ✓')
    } finally {
      editor.destroy()
    }
  })

  it('a revised paragraph stays inside its content control after editing and reopening', async () => {
    const by = 'w:id="2" w:author="Reviewer"'
    const para = `<w:p><w:pPr><w:rPr><w:ins ${by}/></w:rPr></w:pPr><w:ins ${by}><w:r><w:t>Inserted</w:t></w:r></w:ins></w:p>`
    const { editor, save, typeBefore } = await open(
      '<w:sdt><w:sdtPr><w:richText/></w:sdtPr><w:sdtContent>' +
        para +
        '<w:p><w:r><w:t>Tail</w:t></w:r></w:p></w:sdtContent></w:sdt>',
    )
    try {
      expect((await save()).xml).toContain('<w:sdtContent>' + para)
      typeBefore('Inserted', 'X')
      const { bytes, xml } = await save()
      const dom = new DOMParser().parseFromString(xml, 'application/xml')
      const paragraph = dom.getElementsByTagNameNS('*', 'sdtContent')[0]?.firstElementChild
      expect(paragraph?.localName).toBe('p')
      expect(paragraph?.getElementsByTagNameNS('*', 'ins')).toHaveLength(2)
      const block = (await parseDocx(bytes)).blocks[0]
      expect(block.paraMarkIns?.author).toBe('Reviewer')
      expect(block.runs?.map((run) => run.text).join('')).toBe('XInserted')
    } finally {
      editor.destroy()
    }
  })

  it('turning off widow control survives saving and reopening', async () => {
    const { editor, save } = await open('<w:p><w:r><w:t>Paragraph</w:t></w:r></w:p>')
    try {
      editor.commands.setTextSelection(2)
      const initial = paragraphDraft(editor)
      expect(initial.flags.widowControl).toBe(true)
      const draft = { ...initial, flags: { ...initial.flags, widowControl: false } }
      expect(applyParagraphDraft(editor, draft, new Set(['widowControl']))).toBe(true)
      const { bytes, xml } = await save()
      expect(xml).toContain('<w:widowControl w:val="0"/>')
      expect((await parseDocx(bytes)).blocks[0].format?.widowControl).toBe(false)
    } finally {
      editor.destroy()
    }
  })

  it('clearing an explicit false paragraph flag survives saving and reopening', async () => {
    const { editor, save } = await open(
      '<w:p><w:pPr><w:widowControl w:val="0"/></w:pPr><w:r><w:t>Paragraph</w:t></w:r></w:p>',
    )
    try {
      editor.commands.setTextSelection(2)
      editor.commands.resetAttributes('docParagraph', ['widowControl'])
      const { bytes, xml } = await save()
      expect(xml).not.toContain('<w:widowControl')
      expect((await parseDocx(bytes)).blocks[0].format?.widowControl).toBeUndefined()
    } finally {
      editor.destroy()
    }
  })

  for (const action of ['deletion', 'insertion'] as const) {
    it(`tracking a${action === 'insertion' ? 'n' : ''} ${action} inside moved text saves one paired move range`, async () => {
      const by = 'w:author="Original" w:date="2026-10-01T12:00:00Z"'
      const { editor, save } = await open(
        `<w:p><w:moveFromRangeStart w:id="0" ${by} w:name="move1"/>` +
          `<w:moveFrom w:id="1" ${by}><w:r><w:t>abcde</w:t></w:r></w:moveFrom><w:moveFromRangeEnd w:id="0"/></w:p>` +
          `<w:p><w:moveToRangeStart w:id="3" ${by} w:name="move1"/>` +
          `<w:moveTo w:id="4" ${by}><w:r><w:t>abcde</w:t></w:r></w:moveTo><w:moveToRangeEnd w:id="3"/></w:p>`,
      )
      try {
        editor.storage.trackChanges.enabled = true
        editor.storage.trackChanges.author = 'Reviewer'
        let at = -1
        editor.state.doc.descendants((node, pos) => {
          if (
            node.isText &&
            node.text === 'abcde' &&
            node.marks.some((mark) => mark.type.name === 'ins')
          )
            at = pos + 2
        })
        expect(at).toBeGreaterThan(0)
        editor.commands.setTextSelection(action === 'deletion' ? { from: at, to: at + 1 } : at)
        if (action === 'deletion') editor.commands.deleteSelection()
        else editor.commands.insertContent('X')
        const { bytes, xml } = await save()
        const starts = [...xml.matchAll(/<w:moveToRangeStart w:id="(\d+)"/g)].map((m) => m[1])
        const ends = [...xml.matchAll(/<w:moveToRangeEnd w:id="(\d+)"/g)].map((m) => m[1])
        expect(starts).toHaveLength(1)
        expect(ends).toEqual(starts)
        const reopened = await parseDocx(bytes)
        const runs = reopened.blocks[1].runs ?? []
        expect(runs.map((run) => run.text).join('')).toBe(
          action === 'deletion' ? 'abcde' : 'abXcde',
        )
        expect(xml).toContain('w:author="Reviewer"')
        expect(
          new DOMParser().parseFromString(xml, 'application/xml').querySelector('parsererror'),
        ).toBeNull()
      } finally {
        editor.destroy()
      }
    })
  }

  // tdf38575_fullWidthLine.docx: w:line="0" lost its 0 on the way through the editor, so
  // every save regenerated the paragraph and dropped the rule drawn next to its text
  it('a paragraph with an at-least line height of 0 is not regenerated by a save without edits', async () => {
    const { editor, save } = await open(
      '<w:p><w:pPr><w:spacing w:line="0" w:lineRule="atLeast"/></w:pPr>' +
        `<w:r><w:t>Heading over a rule</w:t></w:r>${RULE_RUN}</w:p>`,
    )
    const { changed, xml } = await save()
    editor.destroy()
    expect(changed).toBe(0)
    expect(xml).toContain('<wps:wsp')
  })

  // LibreOffice's gridbefore.docx: a row with fewer cells than the grid ends early in
  // Word; the editor padded it with an empty cell, so every save rewrote the table
  it('a table row that ends early is not regenerated by a save without edits', async () => {
    const cell = (text: string) => `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`
    const { editor, save } = await open(
      '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr>' +
        '<w:tblGrid><w:gridCol w:w="1000"/><w:gridCol w:w="1000"/><w:gridCol w:w="1000"/></w:tblGrid>' +
        `<w:tr>${cell('A1')}${cell('A2')}${cell('A3')}</w:tr>` +
        `<w:tr>${cell('B1')}${cell('B2')}</w:tr></w:tbl><w:p/>`,
    )
    const { changed, xml } = await save()
    editor.destroy()
    expect(changed).toBe(0)
    expect(xml.match(/<w:tc>/g)).toHaveLength(5)
  })

  // LibreOffice's tdf169101_datePicker.docx: an edited paragraph dropped the date picker
  // around its text
  const DATE_SDT =
    '<w:sdt><w:sdtPr><w:alias w:val="Date"/><w:id w:val="78404859"/><w:showingPlcHdr/>' +
    '<w:date><w:dateFormat w:val="d MMMM yyyy"/></w:date></w:sdtPr><w:sdtEndPr/>' +
    '<w:sdtContent><w:r><w:t>Pick a date</w:t></w:r></w:sdtContent></w:sdt>'
  it('a paragraph with an inline content control is not regenerated by a save without edits', async () => {
    const { editor, save } = await open(
      `<w:p><w:r><w:t xml:space="preserve">Due: </w:t></w:r>${DATE_SDT}</w:p>`,
    )
    const { changed, xml } = await save()
    editor.destroy()
    expect(changed).toBe(0)
    expect(xml).toContain(DATE_SDT)
  })

  it('typing in an inline content control keeps the control', async () => {
    const { editor, save, typeBefore } = await open(
      `<w:p><w:r><w:t xml:space="preserve">Due: </w:t></w:r>${DATE_SDT}</w:p>`,
    )
    typeBefore('Due', 'QZXV')
    typeBefore('date', 'the ')
    const { xml } = await save()
    editor.destroy()
    expect(xml.match(/<w:sdt>/g)).toHaveLength(1)
    const sdt = /<w:sdt>[\s\S]*<\/w:sdt>/.exec(xml)![0]
    expect(sdt).toContain('<w:alias w:val="Date"/><w:id w:val="78404859"/>')
    expect(sdt).toContain('<w:date><w:dateFormat w:val="d MMMM yyyy"/></w:date>')
    // the control holds what the user typed now, not its placeholder
    expect(sdt).not.toContain('showingPlcHdr')
    expect(wText(sdt)).toBe('Pick a the date')
    expect(wText(xml)).toBe('QZXVDue: Pick a the date')
  })

  // tdf170516_drawingBeforePlainText.docx: typing beside a control in a table cell rewrote
  // the whole table, which drops what the table model does not hold
  it('typing beside an inline content control in a table cell keeps the table as written', async () => {
    const { editor, save } = await open(
      '<w:tbl><w:tblGrid><w:gridCol w:w="4508"/></w:tblGrid><w:tr><w:tc>' +
        `<w:p>${DATE_SDT}</w:p></w:tc></w:tr></w:tbl><w:p/>`,
    )
    let at = -1
    editor.state.doc.descendants((node, pos) => {
      if (at < 0 && node.isTextblock && node.textContent.includes('Pick')) at = pos + 1
      return at < 0
    })
    editor.view.dispatch(editor.state.tr.insertText('QZXV', at))
    const { xml } = await save()
    editor.destroy()
    expect(xml).toContain('<w:gridCol w:w="4508"/>')
    expect(xml).toContain('<w:alias w:val="Date"/>')
    expect(wText(xml)).toContain('QZXV')
  })

  // tdf169101_datePicker.docx again: a right-aligned tab to the margin came back as a plain tab
  it('an edited paragraph keeps its positional tab', async () => {
    const PTAB = '<w:ptab w:relativeTo="margin" w:alignment="right" w:leader="none"/>'
    const { editor, save, typeBefore } = await open(
      `<w:p><w:r><w:t>Report</w:t></w:r><w:r>${PTAB}</w:r><w:r><w:t>Week 1</w:t></w:r></w:p>`,
    )
    typeBefore('Report', 'QZXV')
    const { xml } = await save()
    editor.destroy()
    expect(xml).toContain(PTAB)
    expect(xml).not.toContain('<w:tab/>')
  })

  // tdf151704_thinColumnHeight.docx: a formatting change in a cell rewrites the table, and
  // that dropped every cell paragraph's style
  it("bolding a word in a table cell keeps the cell paragraph's style", async () => {
    const { editor, save } = await open(
      '<w:tbl><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc><w:p>' +
        '<w:pPr><w:pStyle w:val="BodyText"/></w:pPr><w:r><w:t>Hello world</w:t></w:r>' +
        '</w:p></w:tc></w:tr></w:tbl><w:p/>',
      {
        extraStylesXml:
          '<w:style w:type="paragraph" w:styleId="BodyText"><w:name w:val="Body Text"/></w:style>',
      },
    )
    let at = -1
    editor.state.doc.descendants((node, pos) => {
      if (at < 0 && node.isText && node.text?.includes('world'))
        at = pos + node.text.indexOf('world')
      return at < 0
    })
    editor
      .chain()
      .setTextSelection({ from: at, to: at + 5 })
      .setMark('bold')
      .run()
    const { changed, xml } = await save()
    editor.destroy()
    expect(changed).toBe(1)
    expect(xml).toMatch(/<w:tc>(?:(?!<\/w:tc>)[\s\S])*<w:pStyle w:val="BodyText"\/>/)
  })

  // pagination corpus 23: a rewritten table rounded 4000-twip columns through whole pixels
  // and saved 4005 (Word then drew the table 10 twips wider)
  it('a rewritten table keeps column widths that do not fall on whole pixels', async () => {
    const cell = (text: string) =>
      `<w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`
    const { editor, save } = await open(
      `<w:tbl><w:tblPr/><w:tr>${cell('A')}${cell('B')}</w:tr><w:tr>${cell('C')}${cell('D')}</w:tr></w:tbl><w:p/>`,
    )
    let at = -1
    editor.state.doc.descendants((node, pos) => {
      if (at < 0 && node.type.name === 'docTableCell') at = pos
      return at < 0
    })
    const node = editor.state.doc.nodeAt(at)!
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(at, undefined, { ...node.attrs, fill: 'FF0000' }),
    )
    const { changed, xml } = await save()
    editor.destroy()
    expect(changed).toBe(1)
    expect(xml).toContain('FF0000')
    const widths = [...xml.matchAll(/<w:(?:gridCol|tcW) w:w="(\d+)"/g)].map((m) => m[1])
    expect(widths.length).toBeGreaterThan(0)
    expect(new Set(widths)).toEqual(new Set(['4000']))
  })

  // tdf151704_thinColumnHeight.docx: typing in another style in a cell rewrote the table,
  // dropping the VML text box in that cell
  it('bolding a word in a table cell keeps the rest of the table as written', async () => {
    const BOX =
      '<w:r><w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml" style="position:absolute;width:100pt;height:20pt">' +
      '<v:textbox><w:txbxContent><w:p><w:r><w:t>Boxed</w:t></w:r></w:p></w:txbxContent></v:textbox>' +
      '</v:shape></w:pict></w:r>'
    const { editor, save } = await open(
      '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr>' +
        '<w:tblGrid><w:gridCol w:w="1204"/><w:gridCol w:w="13"/></w:tblGrid><w:tr>' +
        `<w:tc><w:p><w:r><w:t>Hello world</w:t></w:r>${BOX}</w:p></w:tc>` +
        '<w:tc><w:p><w:r><w:t>Other</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/>',
    )
    let at = -1
    editor.state.doc.descendants((node, pos) => {
      if (at < 0 && node.isText && node.text?.includes('world'))
        at = pos + node.text.indexOf('world')
      return at < 0
    })
    editor
      .chain()
      .setTextSelection({ from: at, to: at + 5 })
      .setMark('bold')
      .run()
    const { xml } = await save()
    editor.destroy()
    expect(xml).toContain('<w:gridCol w:w="1204"/><w:gridCol w:w="13"/>')
    expect(xml).toContain('<w:t>Boxed</w:t>')
    expect(xml).toMatch(/<w:b\/>(?:(?!<\/w:r>)[\s\S])*world/)
    expect(xml).toContain('<w:tc><w:p><w:r><w:t>Other</w:t></w:r></w:p></w:tc>')
  })

  // textbox-table.docx: the cell patch refused a cell whose text box holds a table, and
  // the typing was dropped
  it('typing in a table cell that holds a text box with a table is saved', async () => {
    const BOX =
      '<w:r><w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml" style="position:absolute;width:100pt;height:40pt">' +
      '<v:textbox><w:txbxContent><w:tbl><w:tblGrid><w:gridCol w:w="600"/></w:tblGrid>' +
      '<w:tr><w:tc><w:p><w:r><w:t>Inner</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/>' +
      '</w:txbxContent></v:textbox></v:shape></w:pict></w:r>'
    const { editor, save, typeBefore } = await open(
      '<w:tbl><w:tblGrid><w:gridCol w:w="4811"/></w:tblGrid><w:tr><w:tc>' +
        `<w:p>${BOX}<w:r><w:t>Outer</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/>`,
    )
    typeBefore('Outer', 'QZXV')
    const { xml } = await save()
    editor.destroy()
    expect(wText(xml)).toContain('QZXVOuter')
    expect(wText(xml)).toContain('Inner')
  })

  // floattable-in-inlinetable.docx: a commented-out row was read as a row by the cell patch
  it('an XML comment in an edited table stays where it was', async () => {
    const row = (text: string) =>
      `<w:tr><w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc></w:tr>`
    const { editor, save, typeBefore } = await open(
      `<w:tbl><w:tblGrid><w:gridCol w:w="4811"/></w:tblGrid>${row('First')}` +
        `<!--${row('Hidden')}-->${row('Second')}</w:tbl><w:p/>`,
    )
    typeBefore('Second', 'QZXV')
    const { xml } = await save()
    editor.destroy()
    expect(xml.match(/<!--/g)).toHaveLength(1)
    expect(xml).toMatch(/First[\s\S]*<!--[\s\S]*Hidden[\s\S]*-->[\s\S]*QZXVSecond/)
  })

  // tdf123636_newlinePageBreak2.docx: w:line="1" (1/240 of a line) reads as line spacing 0,
  // which the editor did not hand back
  it('a paragraph whose line spacing rounds to 0 is not regenerated by a save without edits', async () => {
    const { editor, save } = await open(
      '<w:p><w:pPr><w:spacing w:after="0" w:line="1" w:lineRule="auto"/></w:pPr>' +
        '<w:r><w:t>Tight</w:t></w:r></w:p>',
    )
    const { changed, xml } = await save()
    editor.destroy()
    expect(changed).toBe(0)
    expect(xml).toContain('w:line="1"')
  })

  // fdo65632.docx: a footnote reference inside a tracked deletion lost the deletion
  it('a footnote reference inside a tracked deletion is not regenerated by a save without edits', async () => {
    const { editor, save } = await open(
      '<w:p><w:del w:id="0" w:author="A" w:date="2013-07-17T12:26:00Z">' +
        '<w:r><w:delText>foo</w:delText></w:r>' +
        '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="1"/></w:r>' +
        '</w:del><w:r><w:t>baz</w:t></w:r></w:p>',
      {
        extraRels:
          '<Relationship Id="rId40" Target="footnotes.xml" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes"/>',
        extraParts: [
          {
            path: 'word/footnotes.xml',
            contentType:
              'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
            xml:
              '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
              '<w:footnote w:id="1"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t>Note</w:t></w:r></w:p></w:footnote>' +
              '</w:footnotes>',
          },
        ],
      },
    )
    const { changed } = await save()
    editor.destroy()
    expect(changed).toBe(0)
  })

  // tdf153255.docx: a reference to a note the file lacks reads as "*" and came back as "1"
  it('a reference to a footnote the file lacks is not regenerated by a save without edits', async () => {
    const { editor, save } = await open(
      '<w:p><w:r><w:t>Page 1</w:t></w:r><w:r><w:footnoteReference w:id="7"/></w:r></w:p>',
    )
    const { changed } = await save()
    editor.destroy()
    expect(changed).toBe(0)
  })

  // textAndImage.docx: text and a picture in one w:r came back as two runs
  it('a run holding text and a picture is not regenerated by a save without edits', async () => {
    const pic =
      '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
      '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      '<pic:pic><pic:blipFill><a:blip r:embed="rId10"/></pic:blipFill>' +
      '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="487680" cy="487680"/></a:xfrm></pic:spPr>' +
      '</pic:pic></a:graphicData></a:graphic>'
    const { editor, save } = await open(
      '<w:p><w:r><w:rPr></w:rPr><w:t>ABC</w:t><w:drawing><wp:inline>' +
        '<wp:extent cx="487680" cy="487680"/><wp:docPr id="1" name="Picture"/>' +
        `${pic}</wp:inline></w:drawing></w:r></w:p>`,
      { withImage: true },
    )
    const { changed } = await save()
    editor.destroy()
    expect(changed).toBe(0)
  })

  // The owner's travel plan: a paragraph whose borders are all reset (w:pBdr of w:val="nil")
  // parses to a display-only format, which the editor does not hand back; the save plan
  // then saw "no format" against "a format" and rewrote the paragraph on every save
  // The owner's SGEL and WTO8 overviews and a lease rider: Word writes a line or page
  // break as a run of its own without properties. The editor joined such a break to the
  // styled run before it, so every save rewrote the paragraph.
  it('a paragraph with a plain line break between styled runs is not regenerated by a save without edits', async () => {
    const bold = (text: string) => `<w:r><w:rPr><w:b/><w:bCs/></w:rPr><w:t>${text}</w:t></w:r>`
    const { editor, save } = await open(
      `<w:p>${bold('Formula')}<w:r><w:br/></w:r>${bold('Effective cost')}</w:p>` +
        `<w:p>${bold('Role:')}<w:r><w:br/><w:t xml:space="preserve">You are </w:t></w:r>${bold('an advisor')}</w:p>` +
        '<w:p><w:r><w:rPr><w:sz w:val="26"/></w:rPr><w:t>Signature</w:t></w:r>' +
        '<w:r><w:br w:type="page"/></w:r></w:p>',
    )
    const { changed } = await save()
    editor.destroy()
    expect(changed).toBe(0)
  })

  // The owner's EV show notes: a link pasted from a web page targets javascript:void(0),
  // which the editor shows as plain text; the save plan saw "no link" against "a link".
  it('a paragraph with an unsafe hyperlink target is not regenerated by a save without edits', async () => {
    const { editor, save, typeBefore } = await open(
      '<w:p><w:r><w:t xml:space="preserve">By </w:t></w:r><w:hyperlink r:id="rIdJs">' +
        '<w:r><w:rPr><w:rStyle w:val="Hyperlink"/></w:rPr><w:t>Vehicle</w:t></w:r></w:hyperlink></w:p>',
      {
        extraRels:
          '<Relationship Id="rIdJs" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="javascript:void(0);" TargetMode="External"/>',
      },
    )
    expect((await save()).changed).toBe(0)
    typeBefore('By', 'X')
    const { changed, xml } = await save()
    editor.destroy()
    expect(changed).toBe(1)
    expect(wText(xml)).toBe('XBy Vehicle')
    // an opened file's link keeps its target, even one the editor will not open
    expect(xml).toMatch(/<w:hyperlink [^>]*r:id="[^"]+"/)
  })

  it('a paragraph with only display-only formatting is not regenerated by a save without edits', async () => {
    const { editor, save } = await open(
      '<w:p><w:pPr><w:pBdr><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/>' +
        '<w:right w:val="nil"/></w:pBdr></w:pPr><w:r><w:t>Day one</w:t></w:r></w:p>',
    )
    const { changed } = await save()
    editor.destroy()
    expect(changed).toBe(0)
  })

  // Known gap (packages/docx-engine save of multi-block content controls): LibreOffice's
  // FDO74775.docx and FDO75133.docx hold the bibliography Word inserts, a Bibliographies
  // building block (heading + a bibliography content control whose field spans
  // paragraphs). Typing in the heading saved </w:sdtContent></w:sdt> without the outer
  // control's opening tags: Word refuses the file and Docs cannot reopen it.
  it('editing the heading of a Word bibliography saves a well-formed document', async () => {
    const run = (inner: string) => `<w:r>${inner}</w:r>`
    const { editor, save } = await open(
      '<w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Bibliographies"/>' +
        '<w:docPartUnique/></w:docPartObj></w:sdtPr><w:sdtEndPr/><w:sdtContent>' +
        '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Bibliography</w:t></w:r></w:p>' +
        '<w:sdt><w:sdtPr><w:bibliography/></w:sdtPr><w:sdtEndPr/><w:sdtContent><w:p>' +
        run('<w:fldChar w:fldCharType="begin"/>') +
        run('<w:instrText xml:space="preserve"> BIBLIOGRAPHY </w:instrText>') +
        run('<w:fldChar w:fldCharType="separate"/>') +
        run('<w:t>John, B. (1995). Suburbs.</w:t>') +
        '</w:p><w:p>' +
        run('<w:fldChar w:fldCharType="end"/>') +
        '</w:p></w:sdtContent></w:sdt></w:sdtContent></w:sdt>',
    )
    let at = -1
    editor.state.doc.descendants((node, pos) => {
      if (at < 0 && node.isTextblock && node.textContent === 'Bibliography') at = pos + 1
      return at < 0
    })
    editor.view.dispatch(editor.state.tr.insertText('X', at))
    const { xml } = await save()
    editor.destroy()
    expect(xml).toContain('XBibliography')
    const dom = new DOMParser().parseFromString(xml, 'application/xml')
    expect(dom.getElementsByTagName('parsererror')).toHaveLength(0)
  })

  // LibreOffice's NumberedList.docx and floattable-nested.docx: typing in a table cell that
  // also holds a nested table was not saved at all. The text patch only compared the
  // nested tables of such a cell, found nothing to patch and kept the original table.
  it('typing beside a nested table in a cell is saved', async () => {
    const cell = (text: string) => `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`
    const { editor, save } = await open(
      '<w:tbl><w:tblGrid><w:gridCol w:w="6000"/></w:tblGrid><w:tr><w:tc>' +
        '<w:p><w:r><w:t>Before inner</w:t></w:r></w:p>' +
        `<w:tbl><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid><w:tr>${cell('A')}${cell('B')}</w:tr></w:tbl>` +
        '<w:p/></w:tc></w:tr></w:tbl><w:p/>',
    )
    let at = -1
    editor.state.doc.descendants((node, pos) => {
      if (at < 0 && node.isTextblock && node.textContent === 'Before inner') at = pos + 1
      return at < 0
    })
    editor.view.dispatch(editor.state.tr.insertText('X', at))
    const { xml } = await save()
    editor.destroy()
    expect(xml).toContain('XBefore inner')
    expect(xml).toMatch(/>A<\/w:t>/)
    expect(xml).toMatch(/>B<\/w:t>/)
  })

  // LibreOffice's testTrackChangesInsertedTableCell.docx, tdf123001.docx and tdf136850.docx:
  // typing in a table cell whose properties carry a tracked change (w:tcPrChange,
  // w:pPrChange, w:rPrChange each hold an older copy of the same element) saved a
  // document.xml that is not well-formed: the cell patch cut each property element at
  // the inner copy's closing tag.
  it('typing in a table cell with tracked property changes saves well-formed XML', async () => {
    const change = 'w:id="1" w:author="A" w:date="2014-02-04T17:08:00Z"'
    const { editor, save } = await open(
      '<w:tbl><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc>' +
        `<w:tcPr><w:tcW w:w="3000" w:type="dxa"/><w:tcPrChange ${change}><w:tcPr>` +
        '<w:tcW w:w="3000" w:type="dxa"/><w:gridSpan w:val="2"/></w:tcPr></w:tcPrChange></w:tcPr>' +
        `<w:p><w:pPr><w:jc w:val="center"/><w:pPrChange ${change}><w:pPr><w:jc w:val="left"/>` +
        '</w:pPr></w:pPrChange></w:pPr>' +
        `<w:r><w:rPr><w:b/><w:rPrChange ${change}><w:rPr><w:i/></w:rPr></w:rPrChange></w:rPr>` +
        '<w:t>Text 1</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/>',
    )
    let at = -1
    editor.state.doc.descendants((node, pos) => {
      if (at < 0 && node.isTextblock && node.textContent === 'Text 1') at = pos + 1
      return at < 0
    })
    editor.view.dispatch(editor.state.tr.insertText('X', at))
    const { xml } = await save()
    editor.destroy()
    expect(xml).toContain('XText 1')
    const dom = new DOMParser().parseFromString(xml, 'application/xml')
    expect(dom.getElementsByTagName('parsererror')).toHaveLength(0)
  })

  // The owner's committee list and CV: a paragraph with text and a text-less DrawingML
  // shape (rule, box, connector) is an editable text paragraph (packages/docx-engine
  // parse.ts, the "Anchored decorative shape" branch). The shape was not in the run
  // model, so typing in the paragraph saved it without the shape.
  it('typing in a paragraph keeps the text-less shape it holds', async () => {
    const { editor, save, typeBefore } = await open(
      `<w:p><w:r><w:t>Some text</w:t></w:r>${RULE_RUN}<w:r><w:t xml:space="preserve"> after</w:t></w:r></w:p>`,
    )
    expect((await save()).changed).toBe(0)
    typeBefore('Some', 'X')
    const { xml } = await save()
    editor.destroy()
    expect(xml).toContain('XSome text')
    // the whole run comes back where it was: the mc:AlternateContent wrapper included
    expect(xml).toContain(RULE_RUN.slice('<w:r>'.length))
    expect(xml.indexOf('<wps:wsp')).toBeGreaterThan(xml.indexOf('XSome text'))
    expect(xml.indexOf('<wps:wsp')).toBeLessThan(xml.indexOf(' after'))
    expect(xml.match(/<wps:wsp/g)).toHaveLength(1)
  })

  it.each([
    [
      'a tracked insertion',
      '<w:ins w:id="7" w:author="A" w:date="2024-01-01T00:00:00Z">',
      '</w:ins>',
    ],
    ['a hyperlink', '<w:hyperlink w:anchor="top">', '</w:hyperlink>'],
  ])('a text-less shape inside %s is kept with its wrapper', async (_name, open_, close) => {
    const { editor, save, typeBefore } = await open(
      `<w:p><w:r><w:t>Some text</w:t></w:r>${open_}${RULE_RUN}${close}<w:r><w:t xml:space="preserve"> after</w:t></w:r></w:p>`,
    )
    expect((await save()).changed).toBe(0)
    typeBefore('Some', 'X')
    const { xml } = await save()
    editor.destroy()
    expect(xml).toContain('XSome text')
    expect(xml).toContain(open_ + RULE_RUN + close)
    expect(xml.match(/<wps:wsp/g)).toHaveLength(1)
  })

  it('a text-less shape inside a tracked move stays inside the move', async () => {
    const by = 'w:author="A" w:date="2026-01-30T16:13:00Z"'
    const { editor, save } = await open(
      `<w:p><w:moveFromRangeStart w:id="0" ${by} w:name="move1"/>` +
        `<w:moveFrom w:id="1" ${by}>${RULE_RUN}</w:moveFrom>` +
        '<w:moveFromRangeEnd w:id="0"/><w:r><w:t>baseline</w:t></w:r>' +
        `<w:moveToRangeStart w:id="3" ${by} w:name="move1"/>` +
        `<w:moveTo w:id="4" ${by}>${RULE_RUN}</w:moveTo>` +
        '<w:moveToRangeEnd w:id="3"/></w:p>',
    )
    // such a paragraph opens as a kept block: it saves exactly as it was
    const { changed, xml } = await save()
    editor.destroy()
    expect(changed).toBe(0)
    expect(xml).toContain(`<w:moveFrom w:id="1" ${by}>${RULE_RUN}</w:moveFrom>`)
    expect(xml).toContain(`<w:moveTo w:id="4" ${by}>${RULE_RUN}</w:moveTo>`)
  })

  // LibreOffice's redline-move.docx: a moved phrase (w:moveFrom here, w:moveTo there,
  // tied by move range markers) became a deletion and an insertion once its paragraph
  // was edited, and the moved-away text went from w:t to w:delText.
  it('typing in a paragraph keeps its tracked moves as moves', async () => {
    const by = 'w:author="A" w:date="2026-01-30T16:13:00Z"'
    const { editor, save, typeBefore } = await open(
      `<w:p><w:moveFromRangeStart w:id="0" ${by} w:name="move1"/>` +
        `<w:moveFrom w:id="1" ${by}><w:r><w:t>move it</w:t></w:r></w:moveFrom>` +
        '<w:moveFromRangeEnd w:id="0"/><w:r><w:t>baseline</w:t></w:r>' +
        `<w:moveToRangeStart w:id="3" ${by} w:name="move1"/>` +
        `<w:moveTo w:id="4" ${by}><w:r><w:t>move it</w:t></w:r></w:moveTo>` +
        '<w:moveToRangeEnd w:id="3"/></w:p>',
    )
    expect((await save()).changed).toBe(0)
    typeBefore('baseline', 'X')
    const { xml } = await save()
    editor.destroy()
    expect(xml).not.toMatch(/<w:(?:ins|del)\b/)
    expect(wText(xml)).toBe('move itXbaselinemove it')
    const at = (re: RegExp) => xml.search(re)
    // the range ends are written with ids of their own; the name pairs the two halves
    const from = /<w:moveFromRangeStart w:id="(\d+)"/.exec(xml)?.[1]
    const to = /<w:moveToRangeStart w:id="(\d+)"/.exec(xml)?.[1]
    const order = [
      at(new RegExp(`<w:moveFromRangeStart w:id="${from}" ${by} w:name="move1"/>`)),
      at(new RegExp(`<w:moveFrom w:id="1" ${by}>`)),
      at(/<\/w:moveFrom>/),
      at(new RegExp(`<w:moveFromRangeEnd w:id="${from}"/>`)),
      at(/Xbaseline/),
      at(new RegExp(`<w:moveToRangeStart w:id="${to}" ${by} w:name="move1"/>`)),
      at(new RegExp(`<w:moveTo w:id="4" ${by}>`)),
      at(/<\/w:moveTo>/),
      at(new RegExp(`<w:moveToRangeEnd w:id="${to}"/>`)),
    ]
    expect(order.every((p) => p >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    const dom = new DOMParser().parseFromString(xml, 'application/xml')
    expect(dom.getElementsByTagName('parsererror')).toHaveLength(0)
  })

  // LibreOffice's tdf87533_bidi.docx: an Arabic run ends in a space its w:t does not
  // preserve. Word and LibreOffice drop that space, and so does the parser; the sweep
  // read the raw w:t and reported the space as lost by the edit.
  it('an edited paragraph saves the text Word shows of a w:t without xml:space', async () => {
    const { editor, save, typeBefore } = await open(
      '<w:p><w:r><w:t>1-</w:t></w:r><w:r><w:t>على زر التشغيل </w:t></w:r>' +
        '<w:r><w:t xml:space="preserve"> (Reboot). </w:t></w:r></w:p>',
    )
    typeBefore('1-', 'X')
    const { xml } = await save()
    editor.destroy()
    // the file's own w:t, whose space at its end Word does not show
    expect(xml).toContain('<w:t>على زر التشغيل </w:t>')
    const reopened = await parseDocx(
      await buildDocx({ bodyXml: /<w:p[ >].*?<\/w:p>/s.exec(xml)![0] }),
    )
    expect(reopened.blocks[0]!.runs!.map((r) => r.text).join('')).toBe(
      'X1-على زر التشغيل (Reboot). ',
    )
  })
})
