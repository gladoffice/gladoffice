// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-source-roundtrip.md, An edited paragraph: every kind of edit, done in the editor
// and saved as the app saves, leaves the rest of the paragraph's XML as it was.
import { pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { applyCase } from '@gladoffice/docs-core/editor/case-transform'
import { deleteCells } from '@gladoffice/docs-core/editor/table-ops'
import { acceptAllRevisions, rejectAllRevisions } from '@gladoffice/docs-core/editor/revisions'
import type { Editor } from '@tiptap/core'
import { addRowAfter } from '@tiptap/pm/tables'
import { applyParagraphStyleId } from '../src/renderer/style-actions'
import { describe, expect, it } from 'vitest'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const own = (s: string) => `<w:r w:rsidR="00AA0001"><w:t xml:space="preserve">${s}</w:t></w:r>`
const part = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
const PROOF = ['<w:proofErr w:type="spellStart"/>', '<w:proofErr w:type="spellEnd"/>']
const MARK = ['<w:bookmarkStart w:id="4" w:name="place"/>', '<w:bookmarkEnd w:id="4"/>']
const PERM = ['<w:permStart w:id="8" w:edGrp="everyone"/>', '<w:permEnd w:id="8"/>']
const DELETED =
  '<w:del w:id="21" w:author="Ann" w:date="2026-01-01T00:00:00Z"><w:r w:rsidR="00AA0002"><w:delText xml:space="preserve">gone </w:delText></w:r></w:del>'
const INSERTED = `<w:ins w:id="22" w:author="Ann" w:date="2026-01-01T00:00:00Z">${own('new ')}</w:ins>`
const FIELD =
  part('begin') +
  '<w:r><w:instrText xml:space="preserve"> MERGEFIELD Name </w:instrText></w:r>' +
  part('separate') +
  own('Smith') +
  part('end')

/** one paragraph with one of each thing the runs do not hold, and the text round it */
const RICH =
  '<w:p w:rsidR="00AA0009"><w:pPr><w:spacing w:after="60"/></w:pPr>' +
  own('Dear ') +
  PROOF[0] +
  own('Annn') +
  PROOF[1] +
  own(' and ') +
  MARK[0] +
  own('all') +
  MARK[1] +
  own(' of ') +
  PERM[0] +
  own('you') +
  PERM[1] +
  own(', ') +
  FIELD +
  own(' tail') +
  '</w:p>'
const BODY = `${RICH}<w:p>${run('Next')}</w:p>`

const select = (editor: Editor, from: string, to = from) =>
  editor.commands.setTextSelection({ from: after(editor, from, 0), to: after(editor, to) })
const bold = (editor: Editor, text: string) => {
  select(editor, text)
  editor.commands.setMark('bold')
}
const pressEnter = (editor: Editor, at: number) => {
  editor.commands.setTextSelection(at)
  const enter = new KeyboardEvent('keydown', { key: 'Enter' })
  editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, enter))
}
const track = (editor: Editor) => {
  editor.storage.trackChanges.enabled = true
  editor.storage.trackChanges.author = 'Me'
}
const swap = (from: string, to: string, whole = BODY) => {
  expect(whole).toContain(from)
  return whole.replace(from, to)
}

const CELL = [
  '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="9000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="9000" w:type="dxa"/></w:tcPr>',
  '</w:tc></w:tr></w:tbl><w:p/>',
] as const

describe.each([
  ['the body', '', ''],
  ['a table cell', ...CELL],
])('an edited paragraph of %s keeps its original XML', (place, head, tail) => {
  /** the bodies of the paragraphs, without the ids a save gives out */
  const body = (xml: string) => {
    const all = xml.replace(/ w14:paraId="[^"]*"/g, '').replace('<w:body>', '')
    expect([all.slice(0, head.length), all.slice(all.length - tail.length)]).toEqual([head, tail])
    return all.slice(head.length, all.length - tail.length)
  }
  const save = async (act: (editor: Editor) => void, bodyXml = BODY) =>
    body(saved(await editAndSave(head + bodyXml + tail, (editor) => void act(editor))).xml)

  it('typing', async () => {
    const xml = await save((e) => e.commands.insertContentAt(after(e, 'al'), 'l'))
    expect(xml).toBe(swap('>all<', '>alll<'))
  })

  it('typing beside a check box or a list form field, which Word writes without a separate', async () => {
    const box =
      '<w:r w:rsidR="00AA0003"><w:fldChar w:fldCharType="begin"><w:ffData><w:name w:val="Check1"/><w:enabled/><w:checkBox><w:sizeAuto/><w:default w:val="0"/></w:checkBox></w:ffData></w:fldChar></w:r>' +
      '<w:r w:rsidR="00AA0004"><w:instrText xml:space="preserve"> FORMCHECKBOX </w:instrText></w:r>'
    const list =
      '<w:r w:rsidR="00AA0003"><w:fldChar w:fldCharType="begin"><w:ffData><w:name w:val="Dept"/><w:enabled/><w:ddList><w:result w:val="1"/><w:listEntry w:val="Sales"/><w:listEntry w:val="R &amp; D"/></w:ddList></w:ffData></w:fldChar></w:r>' +
      '<w:r w:rsidR="00AA0004"><w:instrText xml:space="preserve"> FORMDROPDOWN </w:instrText></w:r>'
    const fields = [box + part('end'), box + part('separate') + part('end')]
    // a body paragraph with a list form field is shown as it is, without editing
    if (head) fields.push(list + part('end'))
    for (const field of fields) {
      const whole = BODY.replace(own('Dear '), own('Dear ') + field)
      const done = await editAndSave(head + whole + tail, (editor) => {
        editor.commands.insertContentAt(after(editor, 'tail'), ' typed')
      })
      expect(saved(done).xml).toContain(whole.replace(' tail', ' tail typed'))
    }
  })

  it('a tracked check box without a separate, accepted or rejected, keeps nothing of the change', async () => {
    const box =
      '<w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:checkBox><w:default w:val="0"/></w:checkBox></w:ffData></w:fldChar></w:r>' +
      `<w:r><w:instrText xml:space="preserve"> FORMCHECKBOX </w:instrText></w:r>${part('end')}`
    const rev = 'w:id="22" w:author="Ann" w:date="2026-01-01T00:00:00Z"'
    for (const [tag, settle] of [
      ['ins', acceptAllRevisions],
      ['del', rejectAllRevisions],
    ] as const) {
      const whole = (field: string) => BODY.replace(own('Dear '), own('Dear ') + field)
      const tracked = head + whole(`<w:${tag} ${rev}>${box}</w:${tag}>`) + tail
      expect(saved(await editAndSave(tracked, settle)).xml).toContain(whole(box))
    }
  })

  it('a tracked index entry, accepted or rejected, keeps nothing of the change', async () => {
    const entry = `${part('begin')}<w:r><w:instrText xml:space="preserve"> XE "Tide" </w:instrText></w:r>${part('end')}`
    const rev = 'w:id="22" w:author="Ann" w:date="2026-01-01T00:00:00Z"'
    for (const [tag, settle] of [
      ['ins', acceptAllRevisions],
      ['moveTo', acceptAllRevisions],
      ['del', rejectAllRevisions],
    ] as const) {
      const whole = (field: string) => `<w:p>${own('Dear ')}${field}${own('you')}</w:p>`
      const inside = tag === 'del' ? entry.replaceAll('w:instrText', 'w:delInstrText') : entry
      const tracked = head + whole(`<w:${tag} ${rev}>${inside}</w:${tag}>`) + tail
      expect(saved(await editAndSave(tracked, settle)).xml).toContain(whole(entry))
    }
  })

  it('formatting only', async () => {
    const xml = await save((e) => bold(e, 'you'))
    expect(xml).toBe(
      swap(own('you'), run('you').replace('<w:r>', '<w:r><w:rPr><w:b/><w:bCs/></w:rPr>')),
    )
  })

  it('a change of case', async () => {
    const xml = await save((e) => void (select(e, 'you'), applyCase(e, 'upper')))
    expect(xml).toBe(swap('>you<', '>YOU<'))
  })

  it('a field result with several looks keeps them', async () => {
    const two = `<w:p>${own('To ')}${swap(own('Smith'), own('Sm') + own('ith').replace('<w:t', '<w:rPr><w:i/></w:rPr><w:t'), FIELD)}${own('!')}</w:p>`
    const xml = await save((e) => e.commands.insertContentAt(after(e, 'To '), 'x '), two)
    expect(xml).toBe(swap('>To <', '>To x <', two))
  })

  it('a moved range keeps its ids', async () => {
    const at = 'w:author="Ann" w:date="2026-01-01T00:00:00Z"'
    const moved = `<w:p>${own('Say ')}<w:moveFromRangeStart w:id="31" ${at} w:name="move1"/><w:moveFrom w:id="32" ${at}>${own('this')}</w:moveFrom><w:moveFromRangeEnd w:id="31"/>${own(' again')}</w:p><w:p><w:moveToRangeStart w:id="33" ${at} w:name="move1"/><w:moveTo w:id="34" ${at}>${own('this')}</w:moveTo><w:moveToRangeEnd w:id="33"/></w:p>`
    const xml = await save((e) => e.commands.insertContentAt(after(e, ' again'), '!'), moved)
    expect(xml).toBe(swap('> again<', '> again!<', moved))
  })

  it('two bookmarks that end in the next paragraph end there only', async () => {
    const [start, end] = [MARK[0]!, MARK[1]!]
    const second = (xml: string) => xml.replace('"4"', '"5"').replace('"place"', '"other"')
    const whole = `<w:p>${start}${second(start)}${own('One')}</w:p><w:p>${own('Two')}${end}${second(end)}</w:p>`
    const xml = await save((e) => e.commands.insertContentAt(after(e, 'One'), '!'), whole)
    expect(xml).toBe(swap('>One<', '>One!<', whole))
  })

  describe('what the person deleted is not in the file', () => {
    it.each([
      ['a word with proofing marks', 'Annn', 'Annn', ['Annn'], []],
      ['the text of a bookmark goes with the bookmark', 'all', 'all', ['>all<', ...MARK], []],
      ['from before a bookmark into a permission range', 'and', 'yo', ['and', 'all', '>yo'], PERM],
      [
        'a field with the text beside it',
        'you',
        ' tail',
        ['you', 'Smith', 'MERGEFIELD', 'fldChar', 'tail'],
        PERM,
      ],
    ])('%s', async (_, from, to, gone, stay) => {
      const xml = await save((e) => void (select(e, from, to), e.commands.deleteSelection()))
      for (const piece of gone) expect(xml).not.toContain(piece)
      for (const piece of stay) expect(xml).toContain(piece)
      expect(xml).toContain('w:rsidR="00AA0009"')
    })
  })

  const tracked = `<w:p>${own('One ')}${DELETED}${PROOF[0]}${INSERTED}${PROOF[1]}${own('two')}</w:p>`
  it('typing beside the tracked changes of another person', async () => {
    const xml = await save((e) => e.commands.insertContentAt(after(e, 'two'), '!'), tracked)
    expect(xml).toBe(swap('>two<', '>two!<', tracked))
  })
  it('typing in an insertion that has a deletion in it', async () => {
    const within = INSERTED.replace('</w:ins>', `${DELETED}${own('text ')}</w:ins>`)
    const whole = `<w:p>${own('One ')}${within}${own('two')}</w:p>`
    const xml = await save((e) => e.commands.insertContentAt(after(e, 'two'), '!'), whole)
    expect(xml).toBe(swap('>two<', '>two!<', whole))
  })
  it('Accept All', async () => {
    const xml = await save((e) => acceptAllRevisions(e), tracked)
    expect(xml).toBe(swap(INSERTED, run('new '), swap(DELETED, '', tracked)))
  })
  it('Reject All', async () => {
    const xml = await save((e) => rejectAllRevisions(e), tracked)
    expect(xml).not.toContain('new ')
    expect(
      xml
        .match(/<w:t [^>]*>[^<]*/g)!
        .map((t) => t.split('>')[1])
        .join(''),
    ).toBe('One gone two')
    expect(xml).not.toMatch(/<w:(?:ins|del|delText)\b/)
  })
  it('a tracked deletion marks the text and takes nothing out', async () => {
    const xml = await save((e) => {
      track(e)
      select(e, 'and', 'you')
      e.commands.deleteSelection()
    })
    for (const piece of [...PROOF, ...MARK, ...PERM, 'w:author="Me"']) expect(xml).toContain(piece)
    expect(
      xml
        .match(/<w:delText[^>]*>[^<]*/g)!
        .map((t) => t.split('>')[1])
        .join(''),
    ).toBe('and all of you')
  })

  it('Enter: the first half is the original, the second a new paragraph', async () => {
    const xml = await save((e) => {
      e.commands.setTextSelection(after(e, ' of '))
      e.commands.splitBlock()
    })
    const [first, second] = xml.split('</w:p>') as [string, string]
    expect(first).toContain(PROOF.join(own('Annn')))
    expect(second).toContain('MERGEFIELD')
    for (const id of [...MARK, ...PERM]) expect(xml.split(id)).toHaveLength(2)
    expect(first + second).toContain('Smith')
  })
  it.each([
    ['paragraph', ''],
    ['list item', '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'],
  ])('Enter in a %s: the second half has its settings and the look of its mark', async (_, num) => {
    const paragraph = (text: string) =>
      `<w:p><w:pPr><w:keepNext/>${num}<w:spacing w:after="60"/><w:textAlignment w:val="center"/><w:rPr><w:color w:val="FF0000"/><w:sz w:val="28"/></w:rPr></w:pPr>${text}</w:p>`
    const xml = await save((e) => pressEnter(e, after(e, 'one')), paragraph(own('onetwo')))
    expect(xml).toBe(paragraph(own('one')) + paragraph(run('two')))
  })
  it.runIf(!head).each(['Heading1', 'Caption'])(
    'Enter before a paragraph with text (%s): that one stays the original',
    async (style) => {
      const whole = `<w:p w:rsidR="00AA0009"><w:pPr><w:pStyle w:val="${style}"/></w:pPr>${MARK.join(own('Aims'))}</w:p>`
      const xml = await save((e) => pressEnter(e, after(e, 'Aims', 0)), whole)
      expect(xml.endsWith(whole)).toBe(true)
      expect(xml.slice(0, -whole.length)).toMatch(/^<w:p>(?:(?!<w:p[ >]|bookmark).)*<\/w:p>$/)
    },
  )
  it('joined paragraphs: the first keeps its markup, in a cell the second too', async () => {
    const xml = await save((e) => {
      e.commands.setTextSelection(after(e, 'Next', 0))
      e.commands.joinBackward()
    })
    expect(xml).toBe(
      head ? swap('</w:p>', `${run('Next')}</w:p>`, RICH) : swap(' tail', ' tailNext', RICH),
    )
  })
  it.runIf(head)(
    'a paragraph taken out of a cell: its text and bookmark go, its permission ends stay',
    async () => {
      const xml = await save((e) => {
        const at = e.state.doc.resolve(after(e, 'Annn'))
        e.view.dispatch(e.state.tr.delete(at.before(), at.after()))
      })
      for (const id of PERM) expect(xml.split(id)).toHaveLength(2)
      expect(xml).not.toMatch(/bookmark|Annn|Smith|MERGEFIELD|proofErr|fldChar/)
      expect(xml.match(/<w:p[ >]/g)).toHaveLength(1)
      expect(xml).toContain(run('Next'))
    },
  )
  it('the paragraph properties alone', async () => {
    const xml = await save(
      (e) =>
        void (select(e, 'you'), e.commands.updateAttributes('docParagraph', { align: 'center' })),
    )
    expect(xml).toBe(
      swap('<w:spacing w:after="60"/>', '<w:spacing w:after="60"/><w:jc w:val="center"/>'),
    )
  })

  it.each(['undo after the save', 'save after the undo'])(
    '%s: the file is the original again',
    async (order) => {
      let first: PmNode | undefined
      const outcome = await editAndSave(head + BODY + tail, (e, parsed) => {
        const before = JSON.stringify(e.getJSON())
        bold(e, 'you')
        if (order === 'undo after the save') {
          const edited = JSON.stringify(e.getJSON())
          first = e.getJSON() as PmNode
          expect(pmDocToSavePlan(first, parsed.blocks).saveBlocks[0]!.kind).not.toBe('original')
          // a save changes the bytes it writes, never the open document
          expect(JSON.stringify(e.getJSON())).toBe(edited)
        }
        e.commands.undo()
        expect(JSON.stringify(e.getJSON())).toBe(before)
      })
      expect(body(saved(outcome).xml)).toBe(BODY)
    },
  )

  it('a second save of the reopened file changes nothing more', async () => {
    const first = saved(
      await editAndSave(
        head + BODY + tail,
        (e) => void e.commands.insertContentAt(after(e, 'al'), 'l'),
      ),
    )
    const { bytes } = first
    expect(body(first.xml)).toContain('alll')
    const again = await editAndSave(
      bytes,
      (e) => void e.commands.insertContentAt(after(e, 'all'), '.'),
    )
    expect(body(saved(again).xml)).toBe(swap('>all<', '>all.l<'))
  })
})

it('a Hebrew word typed in an empty cell turns its paragraph, and the row stays as written', async () => {
  const props = '<w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr>'
  const control = `<w:sdt><w:sdtPr><w:tag w:val="site"/></w:sdtPr><w:sdtContent>${own('Site')}</w:sdtContent></w:sdt>`
  const box = `<w:r><w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml" id="Box" style="width:60pt;height:20pt"><v:textbox><w:txbxContent><w:p>${run('Boxed')}</w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r>`
  const cells = [
    '<w:p/>',
    `<w:p>${MARK[0]}${own('all')}${MARK[1]}${PERM[0]}${own('you')}${PERM[1]}</w:p>`,
    `<w:p>${control}</w:p>`,
    `<w:p>${own('By ')}${box}</w:p>`,
  ]
  const table = `<w:tbl><w:tblPr/><w:tblGrid>${'<w:gridCol w:w="3000"/>'.repeat(4)}</w:tblGrid><w:tr w:rsidR="00AA0003">${cells.map((cell) => `<w:tc>${props}${cell}</w:tc>`).join('')}</w:tr></w:tbl><w:p/>`
  const { xml } = saved(
    await editAndSave(table, (editor) => {
      let at = -1
      editor.state.doc.descendants((node, pos) => {
        if (at < 0 && node.isTextblock) at = pos + 1
      })
      editor.view.dispatch(editor.state.tr.insertText('שלום', at))
    }),
  )
  expect(xml.replace(/ w14:paraId="[^"]*"/g, '').replace('<w:body>', '')).toBe(
    table.replace(
      '<w:p/>',
      '<w:p><w:pPr><w:bidi/></w:pPr><w:r><w:rPr><w:rtl/></w:rPr><w:t xml:space="preserve">שלום</w:t></w:r></w:p>',
    ),
  )
})

describe('left and right in a paragraph its style turns right to left', () => {
  const extraStylesXml =
    '<w:style w:type="paragraph" w:styleId="Rtl"><w:name w:val="Rtl"/><w:pPr><w:bidi/></w:pPr></w:style>'
  const rtl = (text: string) =>
    `<w:p><w:pPr><w:pStyle w:val="Rtl"/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`
  const cell = `<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>${rtl('Text')}</w:tc></w:tr></w:tbl><w:p/>`

  it.each([
    ['the body', rtl('Text'), 'left', 'right'],
    ['the body', rtl('Text'), 'right', 'left'],
    ['a table cell', cell, 'left', 'right'],
    ['a table cell', cell, 'right', 'left'],
  ])('in %s keeps its side in the file (%#)', async (_, bodyXml, align, jc) => {
    const { xml } = saved(
      await editAndSave({ bodyXml, extraStylesXml }, (editor) => {
        const { doc, tr } = editor.state
        const $at = doc.resolve(after(editor, 'Text'))
        editor.view.dispatch(tr.setNodeAttribute($at.before(), 'align', align))
      }),
    )
    expect(xml).toContain(`<w:pStyle w:val="Rtl"/><w:jc w:val="${jc}"/>`)
  })

  it('a body paragraph given the style takes its direction', async () => {
    const { xml } = saved(
      await editAndSave(
        { bodyXml: '<w:p><w:r><w:t>Text</w:t></w:r></w:p>', extraStylesXml },
        (editor) => {
          const { doc, tr } = editor.state
          const at = doc.resolve(after(editor, 'Text')).before()
          const attrs = { ...doc.nodeAt(at)!.attrs, styleId: 'Rtl', align: 'left' }
          editor.view.dispatch(tr.setNodeMarkup(at, undefined, attrs))
        },
      ),
    )
    expect(xml).toContain('<w:pStyle w:val="Rtl"/><w:jc w:val="right"/>')
  })

  it.each([
    ['set with it', '', { styleId: 'Rtl', align: 'left' }, 'right'],
    ['it had', '<w:jc w:val="right"/>', { styleId: 'Rtl' }, 'left'],
    ['it had', '<w:pStyle w:val="Rtl"/><w:jc w:val="left"/>', { styleId: null }, 'right'],
  ])('a cell paragraph given or taken the style keeps the side %s (%#)', async (...args) => {
    const [, pPr, attrs, jc] = args
    const own = rtl('Text').replace('<w:pStyle w:val="Rtl"/>', pPr)
    for (const rowIsNew of [false, true]) {
      const { xml } = saved(
        await editAndSave({ bodyXml: cell.replace(rtl('Text'), own), extraStylesXml }, (editor) => {
          const { doc, tr } = editor.state
          const $at = doc.resolve(after(editor, 'Text'))
          tr.setNodeMarkup($at.before(), undefined, { ...$at.parent.attrs, ...attrs })
          editor.view.dispatch(
            rowIsNew ? tr.setNodeAttribute($at.before(2), 'rowSource', null) : tr,
          )
        }),
      )
      const style = attrs.styleId ? '<w:pStyle w:val="Rtl"/>' : ''
      expect(xml).toContain(`<w:pPr>${style}<w:jc w:val="${jc}"/></w:pPr>`)
    }
  })

  it('a cell paragraph with a direction of its own keeps its side when given the style', async () => {
    const own = '<w:bidi w:val="0"/><w:jc w:val="right"/>'
    // one it had before a tracked change is not its own
    const old = `<w:pPrChange w:id="1" w:author="A"><w:pPr><w:bidi w:val="0"/></w:pPr></w:pPrChange>`
    for (const [had, has] of [
      [own, own],
      [`<w:jc w:val="right"/>${old}`, `<w:jc w:val="left"/>${old}`],
    ]) {
      const bodyXml = cell.replace('<w:pStyle w:val="Rtl"/>', had!)
      const { xml } = saved(
        await editAndSave({ bodyXml, extraStylesXml }, (editor) => {
          const at = editor.state.doc.resolve(after(editor, 'Text')).before()
          editor.view.dispatch(editor.state.tr.setNodeAttribute(at, 'styleId', 'Rtl'))
        }),
      )
      expect(xml).toContain(`<w:pStyle w:val="Rtl"/>${has}</w:pPr>`)
    }
  })
})

it('a tab or a line break deleted beside a nested table is saved', async () => {
  const nested = `<w:tbl><w:tblGrid><w:gridCol w:w="900"/></w:tblGrid><w:tr><w:tc><w:p>${run('In')}</w:p></w:tc></w:tr></w:tbl>`
  for (const mark of ['<w:tab/>', '<w:br/>']) {
    const line = `<w:p><w:r><w:t>a</w:t>${mark}<w:t>b</w:t></w:r></w:p>`
    const bodyXml = `<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc>${nested}${line}</w:tc></w:tr></w:tbl><w:p/>`
    const { xml } = saved(
      await editAndSave(bodyXml, (editor) => {
        const at = after(editor, 'a', 1)
        editor.commands.deleteRange({ from: at, to: at + 1 })
      }),
    )
    expect(xml).toContain(nested)
    expect(xml).not.toContain(mark)
    expect(xml).toMatch(/>ab<|>a<.*>b</)
  }
})

describe('a table written again', () => {
  const cell = (text: string, tcPr: string) =>
    `<w:tc><w:tcPr>${tcPr}</w:tcPr><w:p>${run(text)}</w:p></w:tc>`
  const table = (tblPr: string, widths: number[], rows: string[]) =>
    `<w:tbl><w:tblPr>${tblPr}</w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows.map((row) => `<w:tr>${row}</w:tr>`).join('')}</w:tbl><w:p/>`

  it("a row given a height keeps its cells' pattern, theme colours and percentage widths", async () => {
    const cells =
      cell(
        'one',
        '<w:tcW w:w="4000" w:type="pct"/><w:shd w:val="pct50" w:color="FF0000" w:fill="FFFF00"/>',
      ) +
      cell(
        'two',
        '<w:tcW w:w="1000" w:type="pct"/><w:tcBorders><w:top w:val="single" w:sz="8" w:space="0" w:color="4472C4" w:themeColor="accent1"/></w:tcBorders><w:shd w:val="clear" w:color="auto" w:fill="4472C4" w:themeFill="accent1"/>',
      )
    const bodyXml = table('<w:tblW w:w="5000" w:type="pct"/>', [2000, 6000], [cells])
    const heighten = (editor: Editor, fill?: string) => {
      const $at = editor.state.doc.resolve(after(editor, 'one'))
      const tr = editor.state.tr.setNodeAttribute($at.before(2), 'heightTwips', 600)
      if (fill) tr.setNodeAttribute($at.before(3), 'fill', fill)
      editor.view.dispatch(tr)
    }
    expect(saved(await editAndSave(bodyXml, (editor) => heighten(editor))).xml).toContain(cells)
    const { xml } = saved(await editAndSave(bodyXml, (editor) => heighten(editor, '00FF00')))
    expect(xml).toContain('<w:shd w:val="clear" w:color="auto" w:fill="00FF00"/>')
    expect(xml).not.toContain('pct50')
  })

  it('Delete Cells, shift left, gives the moved cells the width of their new column', async () => {
    const widths = [1000, 2000, 3000]
    const tcW = (w: number) => `<w:tcW w:w="${w}" w:type="dxa"/>`
    const row = (name: string) => widths.map((w, i) => cell(name + i, tcW(w))).join('')
    const bodyXml = table('<w:tblW w:w="6000" w:type="dxa"/>', widths, [row('a'), row('b')])
    const { xml } = saved(
      await editAndSave(bodyXml, (editor) => {
        editor.commands.setTextSelection(after(editor, 'a0'))
        expect(deleteCells('shiftLeft')(editor.state, editor.view.dispatch)).toBe(true)
      }),
    )
    expect(xml).toContain(cell('a1', tcW(1000)) + cell('a2', tcW(2000)))
    expect(xml).toContain(row('b'))
  })

  it('a row added to a table wider than the page is as wide as the others', async () => {
    const [wide, narrow] = [9000, 8000].map((w) => `<w:tcW w:w="${w}" w:type="dxa"/>`)
    const row = cell('one', wide!) + cell('two', narrow!)
    const tblPr = '<w:tblW w:w="17000" w:type="dxa"/><w:tblLayout w:type="fixed"/>'
    const { xml } = saved(
      await editAndSave(table(tblPr, [9000, 8000], [row]), (editor) => {
        editor.commands.setTextSelection(after(editor, 'one'))
        addRowAfter(editor.state, editor.view.dispatch)
      }),
    )
    expect(xml).toContain('<w:gridCol w:w="9000"/><w:gridCol w:w="8000"/>')
    expect(xml.split(wide!)).toHaveLength(3)
    expect(xml.split(narrow!)).toHaveLength(3)
  })
})

describe('a restyled paragraph', () => {
  const KEPT =
    '<w:kinsoku w:val="0"/><w:snapToGrid w:val="0"/><w:spacing w:before="0"/><w:textAlignment w:val="center"/>'
  const LOOK =
    '<w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:lang w:val="fr-FR"/></w:rPr>'
  const NUM = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'
  const pPr = (inner: string) => `<w:p><w:pPr>${inner}</w:pPr>${run('Text')}</w:p>`
  const restyle = (bodyXml: string, act: (editor: Editor) => void, extraStylesXml = '') =>
    editAndSave({ bodyXml, extraStylesXml, withNumbering: true }, (editor) => {
      editor.commands.setTextSelection(after(editor, 'Text'))
      act(editor)
    }).then((outcome) => saved(outcome).xml)

  it('a paragraph given a style, a heading level or a list keeps every property the editor does not hold', async () => {
    const shading = [
      '<w:shd w:val="clear" w:color="auto" w:fill="4472C4" w:themeFill="accent1"/>',
      '<w:shd w:val="pct25" w:color="FF0000" w:fill="00FF00"/>',
    ]
    for (const shd of shading) {
      const had = `<w:kinsoku w:val="0"/>${shd}${KEPT.slice(KEPT.indexOf('/>') + 2)}${LOOK}`
      const quote = await restyle(pPr(had), (e) => applyParagraphStyleId(e, 'Quote', null))
      expect(quote).toContain(`<w:pPr><w:pStyle w:val="Quote"/>${had}</w:pPr>`)
      const heading = await restyle(pPr(had), (e) => applyParagraphStyleId(e, 'Heading1', 1))
      expect(heading).toContain(`<w:pPr><w:pStyle w:val="Heading1"/>${had}</w:pPr>`)
      const item = await restyle(pPr(had), (e) => {
        const attrs = { ...e.state.doc.firstChild!.attrs, kind: 'bullet', numId: '1', ilvl: 0 }
        e.view.dispatch(e.state.tr.setNodeMarkup(0, e.schema.nodes.docListItem, attrs))
      })
      expect(item).toContain(`<w:pPr><w:pStyle w:val="ListParagraph"/>${NUM}${had}</w:pPr>`)
      const plain = await restyle(pPr(`<w:pStyle w:val="ListParagraph"/>${NUM}${had}`), (e) => {
        const attrs = { ...e.state.doc.firstChild!.attrs, styleId: null }
        e.view.dispatch(e.state.tr.setNodeMarkup(0, e.schema.nodes.docParagraph, attrs))
      })
      expect(plain).toContain(`<w:pPr>${had}</w:pPr>`)
    }
  })

  it('a restyled paragraph keeps its side under a right-to-left style', async () => {
    const rtl = (id: string) =>
      `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${id}"/><w:pPr><w:bidi/></w:pPr></w:style>`
    const styles = rtl('Rtl') + rtl('Other')
    for (const [from, to, had, has] of [
      ['', 'Rtl', 'right', 'left'],
      ['Rtl', '', 'left', 'right'],
      ['Rtl', 'Other', 'left', 'left'],
    ]) {
      const named = (id: string) => (id ? `<w:pStyle w:val="${id}"/>` : '')
      const xml = await restyle(
        pPr(`${named(from!)}<w:jc w:val="${had}"/>${LOOK}`),
        (e) => e.view.dispatch(e.state.tr.setNodeAttribute(0, 'styleId', to || null)),
        styles,
      )
      expect(xml).toContain(`<w:pPr>${named(to!)}<w:jc w:val="${has}"/>${LOOK}</w:pPr>`)
    }
  })

  it('tabs and a drop cap taken off a restyled paragraph stay off', async () => {
    const tabs = '<w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs>'
    const frame =
      '<w:framePr w:dropCap="drop" w:lines="3" w:wrap="around" w:vAnchor="text" w:hAnchor="text"/>'
    for (const [had, attr] of [
      [tabs, 'tabStops'],
      [frame, 'dropCap'],
    ])
      for (const style of ['Quote', null]) {
        const xml = await restyle(pPr(had! + LOOK), (e) => {
          expect(e.state.doc.firstChild!.attrs[attr!]).toBeTruthy()
          e.view.dispatch(e.state.tr.setNodeAttribute(0, attr!, null))
          if (style) applyParagraphStyleId(e, style, null)
        })
        const named = style ? `<w:pStyle w:val="${style}"/>` : ''
        expect(xml).toContain(`<w:pPr>${named}${LOOK}</w:pPr>`)
      }
  })

  it('a paragraph with an empty w:pPr is restyled to well-formed XML', async () => {
    const bodyXml = `<w:p><w:pPr />${run('Text')}</w:p>`
    const styled = await restyle(bodyXml, (e) => applyParagraphStyleId(e, 'Quote', null))
    expect(styled).toContain('<w:p><w:pPr><w:pStyle w:val="Quote"/></w:pPr><w:r>')
    const centred = await restyle(bodyXml, (e) =>
      e.view.dispatch(e.state.tr.setNodeAttribute(0, 'align', 'center')),
    )
    expect(centred).toContain('<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r>')
  })

  it('a restyled paragraph with a direction of its own keeps its side', async () => {
    const rtl =
      '<w:style w:type="paragraph" w:styleId="Rtl"><w:name w:val="Rtl"/><w:pPr><w:bidi/></w:pPr></w:style>'
    const had = `<w:bidi w:val="0"/><w:jc w:val="right"/>${LOOK}`
    const xml = await restyle(
      pPr(had),
      (e) => e.view.dispatch(e.state.tr.setNodeAttribute(0, 'styleId', 'Rtl')),
      rtl,
    )
    expect(xml).toContain(`<w:pPr><w:pStyle w:val="Rtl"/>${had}</w:pPr>`)
  })

  it('Enter after a heading leaves the look of its mark behind', async () => {
    const heading = `<w:pStyle w:val="Heading1"/>${KEPT}`
    const xml = await restyle(pPr(heading + LOOK), (e) => pressEnter(e, after(e, 'Text')))
    expect(xml).toContain(`<w:pPr>${heading}${LOOK}</w:pPr>`)
    expect(xml.split(LOOK)).toHaveLength(2)
    expect(xml).toContain(`<w:p><w:pPr>${KEPT}</w:pPr></w:p>`)
  })
})
