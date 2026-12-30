// SPDX-License-Identifier: Apache-2.0
// Fields and comment ranges survive typing into their paragraph or table cell
// (docs/spec/docs-source-roundtrip.md, Fields and comment ranges stay): the real-file round
// trip (tools/roundtrip) found them lost, so the field guard refused the save.
import { replaceText } from '@gladoffice/docs-core/editor/caret-marks'
import { acceptAllRevisions, rejectAllRevisions } from '@gladoffice/docs-core/editor/revisions'
import { addReplyToCommentRange } from '@gladoffice/docs-core/editor/comments'
import { parseDocx } from '@gladoffice/docx-engine'
import { describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const field = (instr: string, result: string) =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r>` +
  `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${result}<w:r><w:fldChar w:fldCharType="end"/></w:r>`
/** `IF { =A1 } > 2 "yes" "no"` showing `yes` (field-if-inside-if.docx) */
const ifField =
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> IF </w:instrText></w:r>` +
  field('=A1', run('3')) +
  `<w:r><w:instrText xml:space="preserve"> > 2 "yes" "no" </w:instrText></w:r>` +
  `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${run('yes')}<w:r><w:fldChar w:fldCharType="end"/></w:r>`
/** a MERGEFIELD Word wrote without a separate or a result (tdf129582.docx) */
const mergeNoResult =
  '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> MERGEFIELD "Nome" </w:instrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r>'

const cell = (inner: string) =>
  `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p>${inner}</w:p></w:tc>`
const table = (cells: string[]) =>
  `<w:tbl><w:tblPr/><w:tblGrid>${cells.map(() => '<w:gridCol w:w="2000"/>').join('')}</w:tblGrid>` +
  `<w:tr>${cells.map(cell).join('')}</w:tr></w:tbl><w:p>${run('After')}</w:p>`

const COMMENTS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  [1, 2, 3]
    .map((id) => `<w:comment w:id="${id}" w:author="A"><w:p>${run(`note ${id}`)}</w:p></w:comment>`)
    .join('') +
  '</w:comments>'
const withComments = (bodyXml: string) => ({
  bodyXml,
  extraRels:
    '<Relationship Id="rIdComments" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>',
  extraParts: [
    {
      path: 'word/comments.xml',
      xml: COMMENTS,
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml',
    },
  ],
})
const cStart = (id: number) => `<w:commentRangeStart w:id="${id}"/>`
const cEnd = (id: number) => `<w:commentRangeEnd w:id="${id}"/>`
const cRef = (id: number) => `<w:r><w:commentReference w:id="${id}"/></w:r>`

/** the comment markers of `xml` by id, in order ('s' start, 'e' end, 'r' reference) */
function commentMarks(xml: string) {
  const out: Record<string, string> = {}
  for (const m of xml.matchAll(/<w:comment(RangeStart|RangeEnd|Reference) w:id="(\d+)"/g))
    out[m[2]!] = (out[m[2]!] ?? '') + { RangeStart: 's', RangeEnd: 'e', Reference: 'r' }[m[1]!]
  return out
}

const typeAt = (text: string) => (editor: Parameters<Parameters<typeof editAndSave>[1]>[0]) => {
  editor.commands.insertContentAt(after(editor, text, 0), 'typed ')
}

it('a replacement across comment boundaries keeps both ranges', async () => {
  const body = `<w:p>${cStart(1)}${run('He answers.')}${cEnd(1)}${cRef(1)}${run(' ')}${cStart(2)}${run('Author B comments.')}${cEnd(2)}${cRef(2)}</w:p>`
  const changed = saved(
    await editAndSave(withComments(body), (editor) => {
      Object.assign(editor.storage.trackChanges, { enabled: true, author: 'Lee' })
      editor.view.dispatch(
        replaceText(
          editor.state.tr,
          after(editor, 'answers', 0),
          after(editor, 'Author B'),
          'replies. Reviewer B',
        ),
      )
    }),
  )
  const restored = saved(await editAndSave(changed.bytes, rejectAllRevisions))
  expect(commentMarks(restored.xml)).toEqual({ 1: 'ser', 2: 'ser' })
  for (const [id, text] of [
    [1, 'He answers.'],
    [2, 'Author B comments.'],
  ] as const)
    expect(
      restored.xml
        .split(cStart(id))[1]!
        .split(cEnd(id))[0]!
        .replace(/<[^>]*>/g, ''),
    ).toBe(text)
})

describe('fields survive typing', () => {
  it('typing into a table cell keeps a formula field', async () => {
    const out = saved(
      await editAndSave(
        table([`${run('Total ')}${field('=50*40', run('2000'))}`]),
        typeAt('Total'),
      ),
    )
    expect(out.xml).toContain('typed')
    expect(out.xml).toMatch(/fldCharType="begin".*=50\*40.*separate.*2000.*fldCharType="end"/)
  })

  it('a bookmark field links its formatted text and keeps its instruction after typing nearby', async () => {
    const code = 'HYPERLINK  \\l "bm1" \\o "Go there"'
    const label = run('Part ') + '<w:r><w:rPr><w:b/></w:rPr><w:t>one</w:t></w:r>'
    const para = '<w:p>' + run('See ') + field(code, label) + '</w:p>'
    const body =
      para +
      '<w:p><w:bookmarkStart w:id="1" w:name="bm1"/>' +
      run('Heading') +
      '<w:bookmarkEnd w:id="1"/></w:p>'
    const out = saved(
      await editAndSave(body, (editor) => {
        const links = editor.view.dom.querySelectorAll('a[href="#bm1"][title="Go there"]')
        expect(Array.from(links, (link) => link.textContent).join('')).toBe('Part one')
        typeAt('See')(editor)
      }),
    )
    expect(out.xml).toContain('typed')
    expect(out.xml.split('> ' + code + ' </w:instrText>')).toHaveLength(2)
    expect(saved(await editAndSave(body, typeAt('Heading'))).xml).toContain(para)
  })

  it('typing into a paragraph keeps a HYPERLINK field as a field', async () => {
    const out = saved(
      await editAndSave(
        `<w:p>${run('See ')}${field('HYPERLINK "https://example.com/a" \\o "tip"', run('site'))}</w:p>`,
        typeAt('See'),
      ),
    )
    expect(out.xml).toContain('typed')
    expect(out.xml).not.toContain('<w:hyperlink')
    expect(out.xml).toMatch(
      /fldCharType="begin".*HYPERLINK "https:\/\/example\.com\/a" \\o "tip".*separate.*site.*fldCharType="end"/,
    )
  })

  it('typing into a paragraph keeps a reference-only comment without a range', async () => {
    const out = saved(
      await editAndSave(
        withComments(`<w:p>${run('noted')}${cRef(1)}${run(' body')}</w:p>`),
        typeAt('body'),
      ),
    )
    expect(out.xml).toContain('typed')
    expect(commentMarks(out.xml)).toEqual({ 1: 'r' })
  })

  it('typing into a table cell keeps an IF field and the field nested in it', async () => {
    const out = saved(await editAndSave(table([`${run('Is ')}${ifField}`]), typeAt('Is')))
    expect(out.xml).toContain('typed')
    expect(out.xml.match(/fldCharType="begin"/g)).toHaveLength(2)
    // the code is the file's own bytes, its > too
    expect(out.xml).toMatch(/> IF <.*=A1.*> 2 "yes" "no".*yes/)
  })

  it('typing into a table cell keeps a mail-merge field without a result', async () => {
    const out = saved(await editAndSave(table([`${run('Name ')}${mergeNoResult}`]), typeAt('Name')))
    expect(out.xml).toContain('typed')
    expect(out.xml).toContain('MERGEFIELD "Nome"')
    expect(out.xml.match(/fldCharType="(begin|end)"/g)).toHaveLength(2)
  })

  it('typing into a table cell keeps a simple field the editor does not model', async () => {
    const out = saved(
      await editAndSave(
        table([
          `${run('Figure ')}<w:fldSimple w:instr=" SEQ Figure \\* ARABIC ">${run('1')}</w:fldSimple>`,
        ]),
        typeAt('Figure'),
      ),
    )
    expect(out.xml).toMatch(
      /<w:fldSimple w:instr=" SEQ Figure \\\* ARABIC "><w:r>.*1<\/w:t><\/w:r><\/w:fldSimple>/,
    )
  })

  it('typing into a paragraph keeps a simple field as a simple field', async () => {
    const out = saved(
      await editAndSave(
        `<w:p>${run('Printed ')}<w:fldSimple w:instr=" DATE ">${run('1/2/2026')}</w:fldSimple></w:p>`,
        typeAt('Printed'),
      ),
    )
    expect(out.xml).toContain('typed')
    expect(out.xml).toMatch(/<w:fldSimple w:instr=" DATE ">.*1\/2\/2026.*<\/w:fldSimple>/)
    expect(out.xml).not.toContain('fldChar')
  })

  // tdf149649.docx: the form field's result is the whole table and the caption after it
  it('typing into a table cell keeps a form field whose result runs on past the table', async () => {
    const begin =
      '<w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:name w:val="Text1"/><w:textInput/></w:ffData></w:fldChar></w:r>'
    const out = saved(
      await editAndSave(
        table([
          `${run('Name ')}${begin}<w:r><w:instrText xml:space="preserve"> FORMTEXT </w:instrText></w:r>` +
            `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${run('Data File')}`,
        ]).replace(run('After'), `${run('Figure 1')}<w:r><w:fldChar w:fldCharType="end"/></w:r>`),
        (editor) => {
          typeAt('Name')(editor)
          // part of its result formatted: still one field
          const bold = editor.schema.marks.bold!.create()
          editor.view.dispatch(
            editor.state.tr.addMark(after(editor, 'Data', 0), after(editor, 'Data'), bold),
          )
        },
      ),
    )
    expect(out.xml).toMatch(
      /typed.*<w:ffData>.*> FORMTEXT <.*separate.*<w:b\/>.*Data<.* File.*<\/w:tbl>.*Figure 1.*fldCharType="end"/,
    )
    expect(out.xml.match(/fldCharType="(begin|end)"/g)).toEqual([
      'fldCharType="begin"',
      'fldCharType="end"',
    ])
  })

  // if-field.docx: an IF begun before a table whose code runs through a cell
  it("typing into a table cell keeps the part of a field's code the cell holds", async () => {
    const separate = '<w:r><w:fldChar w:fldCharType="separate"/></w:r>'
    const end = '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
    // the code goes on after the table, or ends in the cell with its separate
    for (const [inCell, afterTable] of [
      ['', `<w:r><w:instrText>"""</w:instrText></w:r>${end}`],
      [separate, end],
    ]) {
      const out = saved(
        await editAndSave(
          `<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> IF ="B" "</w:instrText></w:r></w:p>` +
            table([
              `<w:r><w:instrText>Catégorie</w:instrText></w:r>${inCell}${run('Seen')}`,
            ]).replace(run('After'), afterTable!),
          typeAt('Seen'),
        ),
      )
      expect(out.xml).toMatch(/<w:tc>.*<w:instrText>Catégorie<\/w:instrText>.*typed Seen/)
      expect(out.xml.includes(`Catégorie</w:instrText></w:r>${separate}`)).toBe(!!inCell)
    }
  })
})

describe('comment ranges survive typing', () => {
  it('a comment follows its deleted text on Accept All and Reject All after reopening', async () => {
    const marked = cStart(1) + run('One') + cEnd(1) + cRef(1)
    const { bytes } = saved(
      await editAndSave(withComments(table([marked])), (editor) => {
        editor.storage.trackChanges.enabled = true
        editor.commands.deleteRange({ from: after(editor, 'One', 0), to: after(editor, 'One') })
      }),
    )
    const rejected = saved(await editAndSave(bytes, rejectAllRevisions))
    expect(rejected.xml).toContain(marked)
    expect((await parseDocx(rejected.bytes)).comments[0]!.text).toBe('note 1')
    const accepted = saved(await editAndSave(bytes, acceptAllRevisions))
    expect(accepted.xml).not.toMatch(/w:del|w:comment|One/)
    expect((await parseDocx(accepted.bytes)).comments.map((c) => c.id)).toEqual(['2', '3'])
  })

  it('typing into a commented paragraph keeps the comment around its text', async () => {
    const out = saved(
      await editAndSave(
        withComments(`<w:p>${run('Hello ')}${cStart(1)}${run('world')}${cEnd(1)}${cRef(1)}</w:p>`),
        typeAt('Hello'),
      ),
    )
    expect(out.xml).toMatch(/typed.*commentRangeStart w:id="1".*world.*commentRangeEnd w:id="1"/)
    expect(commentMarks(out.xml)).toEqual({ 1: 'ser' })
  })

  it('typing into the first paragraph of a comment over two paragraphs leaves it paired', async () => {
    const out = saved(
      await editAndSave(
        withComments(
          `<w:p>${cStart(1)}${run('First')}</w:p><w:p>${run('Second')}${cEnd(1)}${cRef(1)}</w:p>`,
        ),
        typeAt('First'),
      ),
    )
    expect(commentMarks(out.xml)).toEqual({ 1: 'ser' })
  })

  it('typing into the last paragraph of a comment over two paragraphs leaves it paired', async () => {
    const out = saved(
      await editAndSave(
        withComments(
          `<w:p>${cStart(1)}${run('First')}</w:p><w:p>${run('Second')}${cEnd(1)}${cRef(1)}</w:p>`,
        ),
        typeAt('Second'),
      ),
    )
    expect(commentMarks(out.xml)).toEqual({ 1: 'ser' })
  })

  it('typing into a paragraph keeps a comment whose range holds no text', async () => {
    // Comment003.docx: ranges around nothing but other comments' references
    const out = saved(
      await editAndSave(
        withComments(`<w:p>${cStart(1)}${cEnd(1)}${cRef(1)}${run('Body text')}</w:p>`),
        typeAt('Body'),
      ),
    )
    expect(commentMarks(out.xml)).toEqual({ 1: 'ser' })
  })

  it('typing into a table cell keeps a comment that starts in it and ends in another cell', async () => {
    // rowWithComment.docx
    const out = saved(
      await editAndSave(
        withComments(table([`${cStart(2)}${run('One')}`, `${run('Two')}${cEnd(2)}${cRef(2)}`])),
        typeAt('One'),
      ),
    )
    expect(out.xml).toContain('typed')
    expect(commentMarks(out.xml)).toEqual({ 2: 'ser' })
  })

  it('splitting the last paragraph of a comment keeps its last word in the range', async () => {
    const body = `<w:p>${cStart(1)}${run('One')}</w:p><w:p>${run('Two three')}${cEnd(1)}${cRef(1)}</w:p>`
    const { xml } = saved(
      await editAndSave(withComments(body), (editor) => {
        editor.commands.setTextSelection(after(editor, 'Two '))
        editor.commands.splitBlock()
      }),
    )
    expect(commentMarks(xml)).toEqual({ 1: 'ser' })
    expect(xml.slice(xml.indexOf(cStart(1)), xml.indexOf(cEnd(1)))).toContain('>three<')
  })

  it('splitting the last line of a cell comment keeps its last word in the range', async () => {
    const body = table([
      `${cStart(1)}${run('One')}</w:p><w:p>${run('Two three')}${cEnd(1)}${cRef(1)}`,
    ])
    const { xml } = saved(
      await editAndSave(withComments(body), (editor) => {
        editor.commands.setTextSelection(after(editor, 'Two '))
        editor.commands.splitBlock()
      }),
    )
    expect(commentMarks(xml)).toEqual({ 1: 'ser' })
    expect(xml.split(cEnd(1))[0]).toContain('>three<')
  })

  it('Enter in a commented paragraph writes the comment once', async () => {
    const out = saved(
      await editAndSave(
        withComments(
          `<w:p>${run('Hello ')}${cStart(1)}${run('world')}${cEnd(1)}${cRef(1)}${cStart(3)}</w:p>` +
            `<w:p>${run('More')}${cEnd(3)}${cRef(3)}</w:p>`,
        ),
        (editor) => {
          editor.commands.setTextSelection(after(editor, 'Hello '))
          editor.commands.splitBlock()
        },
      ),
    )
    expect(commentMarks(out.xml)).toEqual({ 1: 'ser', 3: 'ser' })
  })

  it('Enter inside commented text writes the comment once', async () => {
    const out = saved(
      await editAndSave(
        withComments(`<w:p>${run('Hello ')}${cStart(1)}${run('world')}${cEnd(1)}${cRef(1)}</w:p>`),
        (editor) => {
          editor.commands.setTextSelection(after(editor, 'wo'))
          editor.commands.splitBlock()
        },
      ),
    )
    expect(commentMarks(out.xml)).toEqual({ 1: 'ser' })
  })

  it('replacing the text before a comment kept by its markers does not bring the text back', async () => {
    const out = saved(
      await editAndSave(
        withComments(
          `<w:p><w:r><w:rPr/><w:t>OLD</w:t></w:r>${cStart(1)}${cEnd(1)}` +
            `<w:r><w:rPr><w:b/></w:rPr><w:commentReference w:id="1"/></w:r></w:p>`,
        ),
        (editor) => {
          const at = after(editor, 'OLD', 0)
          editor.view.dispatch(editor.state.tr.insertText('NEW', at, at + 3))
        },
      ),
    )
    expect(out.xml).toContain('NEW')
    expect(out.xml).not.toContain('OLD')
    expect(commentMarks(out.xml)).toEqual({ 1: 'ser' })
  })

  it('a reference Word wrote on its own line is kept', async () => {
    // annotation-formatting.docx: white space between the run's properties and the reference
    const out = saved(
      await editAndSave(
        withComments(
          `<w:p>${cStart(1)}${run('a')}${cEnd(1)}<w:r>\n<w:rPr><w:b/></w:rPr>\n` +
            `<w:commentReference w:id="1"/>\n</w:r>${run(' body')}</w:p>`,
        ),
        (editor) => {
          const at = after(editor, 'a', 0)
          editor.view.dispatch(editor.state.tr.delete(at, at + 1))
        },
      ),
    )
    expect(commentMarks(out.xml)).toEqual({ 1: 'ser' })
  })

  it('a range end written with a closing tag keeps its start', async () => {
    const out = saved(
      await editAndSave(
        withComments(
          `<w:p>${cStart(1)}${run('Kept')}<w:commentRangeEnd w:id="1"></w:commentRangeEnd>${cRef(1)}</w:p>` +
            `<w:p>${run('Other')}</w:p>`,
        ),
        typeAt('Other'),
      ),
    )
    expect(out.xml).toContain(cStart(1))
  })

  const overThree = withComments(
    `<w:p>${cStart(1)}${run('First')}</w:p><w:p>${run('Second')}</w:p>` +
      `<w:p>${run('Third')}${cEnd(1)}${cRef(1)}</w:p><w:p>${run('Tail')}</w:p>`,
  )
  it('a reply to a comment over several paragraphs gets the same range', async () => {
    const out = saved(
      await editAndSave(overThree, (editor) => {
        expect(addReplyToCommentRange(editor, '1', '2')).toBe(true)
      }),
    )
    expect(commentMarks(out.xml)).toEqual({ 1: 'ser', 2: 'ser' })
    expect(out.xml).toMatch(/RangeStart w:id="2".*First<.*Third<.*RangeEnd w:id="2"/s)
  })

  const removeBlock = (editor: Parameters<Parameters<typeof editAndSave>[1]>[0], text: string) => {
    const $at = editor.state.doc.resolve(after(editor, text, 0))
    editor.view.dispatch(editor.state.tr.delete($at.before(), $at.after()))
  }

  it('deleting the last paragraph of a comment over several keeps the comment', async () => {
    const out = saved(await editAndSave(overThree, (editor) => removeBlock(editor, 'Third')))
    expect(commentMarks(out.xml)).toEqual({ 1: 'ser' })
    // the range ends with the last paragraph left of it
    expect(out.xml).toMatch(/First<.*Second<.*commentRangeEnd.*Tail</s)
  })

  it('deleting all but the first paragraph of a comment keeps the comment and its reply there', async () => {
    const out = saved(
      await editAndSave(overThree, (editor) => {
        addReplyToCommentRange(editor, '1', '2')
        removeBlock(editor, 'Third')
        removeBlock(editor, 'Second')
      }),
    )
    expect(commentMarks(out.xml)).toEqual({ 1: 'ser', 2: 'ser' })
    expect(out.xml).toMatch(/First<.*commentRangeEnd.*Tail</s)
  })

  it('deleting every paragraph of a comment writes no marker of it', async () => {
    const out = saved(
      await editAndSave(overThree, (editor) => {
        for (const text of ['Third', 'Second', 'First']) removeBlock(editor, text)
      }),
    )
    expect(commentMarks(out.xml)).toEqual({})
  })

  it('joining the paragraphs of a comment over two paragraphs keeps the comment', async () => {
    const out = saved(
      await editAndSave(
        withComments(
          `<w:p>${cStart(1)}${run('First')}</w:p><w:p>${run('Second')}${cEnd(1)}${cRef(1)}</w:p>`,
        ),
        (editor) => {
          editor.commands.setTextSelection(after(editor, 'Second', 0))
          editor.commands.joinBackward()
        },
      ),
    )
    expect(commentMarks(out.xml)).toEqual({ 1: 'ser' })
  })
})

describe('kept fields stay one field', () => {
  const cellFormula = table([`${run('Total ')}${field('=50*40', run('2000'))}`])

  it('a formula result formatted in part writes one field', async () => {
    const out = saved(
      await editAndSave(cellFormula, (editor) => {
        const at = after(editor, '2000', 0)
        editor.view.dispatch(
          editor.state.tr.addMark(at, at + 1, editor.state.schema.marks.bold!.create()),
        )
      }),
    )
    expect(out.xml.match(/=50\*40/g)).toHaveLength(1)
    expect(out.xml.match(/fldCharType="end"/g)).toHaveLength(1)
    expect(out.xml).toMatch(/separate.*<w:b\/>.*2.*000.*fldCharType="end"/)
  })

  it('an edited instruction drops the code as read', async () => {
    const { fieldRangeAt, setFieldInstr } = await import('@gladoffice/docs-core/editor/field-codes')
    const outcome = await editAndSave(cellFormula, (editor) => {
      const range = fieldRangeAt(editor.state, after(editor, '2000', 1))!
      setFieldInstr(editor, range, '=100*40', '4000')
    })
    const { xml } = saved(outcome)
    expect(xml).not.toContain('=50*40')
    expect(xml).toMatch(/=100\*40.*separate.*4000.*fldCharType="end"/)
  })

  it('a locked simple field keeps its lock', async () => {
    const out = saved(
      await editAndSave(
        table([
          `${run('Figure ')}<w:fldSimple w:instr=" SEQ Figure " w:fldLock="true">${run('1')}</w:fldSimple>`,
        ]),
        typeAt('Figure'),
      ),
    )
    expect(out.xml).toContain('<w:fldSimple w:instr=" SEQ Figure " w:fldLock="true">')
  })

  it('typing into a table cell keeps a dropdown form field', async () => {
    const dropdown =
      '<w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:name w:val="Dept"/><w:ddList>' +
      '<w:result w:val="1"/><w:listEntry w:val="Sales"/><w:listEntry w:val="Engineering"/>' +
      '</w:ddList></w:ffData></w:fldChar></w:r>' +
      '<w:r><w:instrText xml:space="preserve"> FORMDROPDOWN </w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
    const out = saved(await editAndSave(table([`${run('Dept ')}${dropdown}`]), typeAt('Dept')))
    expect(out.xml).toContain(dropdown)
  })

  it('a simple field result formatted in part writes one field', async () => {
    const out = saved(
      await editAndSave(
        table([`${run('Figure ')}<w:fldSimple w:instr=" SEQ Figure ">${run('12')}</w:fldSimple>`]),
        (editor) => {
          const at = after(editor, '12', 0)
          editor.view.dispatch(
            editor.state.tr.addMark(at, at + 1, editor.state.schema.marks.bold!.create()),
          )
        },
      ),
    )
    // written complex, so its parts may sit in different revisions or links
    expect(out.xml.match(/SEQ Figure/g)).toHaveLength(1)
    expect(out.xml).toMatch(/SEQ Figure.*separate.*<w:b\/>.*1.*2.*fldCharType="end"/)
  })

  it('a simple field nested in an IF stays in its code', async () => {
    const out = saved(
      await editAndSave(
        table([
          `${run('Is ')}<w:r><w:fldChar w:fldCharType="begin"/></w:r>` +
            `<w:r><w:instrText xml:space="preserve"> IF </w:instrText></w:r>` +
            `<w:fldSimple w:instr=" PAGE ">${run('3')}</w:fldSimple>` +
            `<w:r><w:instrText xml:space="preserve"> > 2 "yes" "no" </w:instrText></w:r>` +
            `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${run('yes')}<w:r><w:fldChar w:fldCharType="end"/></w:r>`,
        ]),
        typeAt('Is'),
      ),
    )
    expect(out.xml).toMatch(/> IF <.*<w:fldSimple w:instr=" PAGE ">.*> 2 "yes" "no".*yes/)
  })

  it('a field without a result after a finished tracked move is kept', async () => {
    const move =
      '<w:moveToRangeStart w:id="5" w:author="A" w:name="m1"/>' +
      `<w:moveTo w:id="6" w:author="A">${run('Moved ')}</w:moveTo><w:moveToRangeEnd w:id="5"/>`
    const out = saved(
      await editAndSave(table([`${run('Name ')}${move}${mergeNoResult}`]), typeAt('Name')),
    )
    expect(out.xml).toContain('MERGEFIELD "Nome"')
  })

  it('a field whose result is an empty text is kept', async () => {
    const out = saved(
      await editAndSave(
        table([`${run('Name ')}${field('MERGEFIELD Name', '<w:r><w:t></w:t></w:r>')}`]),
        typeAt('Name'),
      ),
    )
    expect(out.xml.match(/MERGEFIELD Name/g)).toHaveLength(1)
  })

  it('a simple field split by a tracked deletion is written as one complex field', async () => {
    const out = saved(
      await editAndSave(
        `<w:p>${run('On ')}<w:fldSimple w:instr=" DATE ">${run('2/15/2008')}</w:fldSimple></w:p>`,
        (editor) => {
          const at = after(editor, '2/15', 0)
          const del = editor.state.schema.marks.del!.create({ author: 'A', date: null, id: null })
          editor.view.dispatch(editor.state.tr.addMark(at, at + 1, del))
        },
      ),
    )
    expect(out.xml).not.toContain('fldSimple')
    expect(out.xml.match(/fldCharType="begin"/g)).toHaveLength(1)
    expect(out.xml).toMatch(/<w:del\b.*2.*<\/w:del>.*\/15\/2008.*fldCharType="end"/)
  })

  it('text in the run of a field character is read and written before the field', async () => {
    const outcome = await editAndSave(
      table([
        `${run('Name ')}<w:r><w:t>OLD</w:t><w:fldChar w:fldCharType="begin"/></w:r>` +
          '<w:r><w:instrText xml:space="preserve"> MERGEFIELD Name </w:instrText></w:r>' +
          '<w:r><w:fldChar w:fldCharType="end"/></w:r>',
      ]),
      typeAt('Name'),
    )
    const { xml } = saved(outcome)
    // still in the run of the field character
    expect(xml).toMatch(/>typed Name <.*>OLD<\/w:t><w:fldChar w:fldCharType="begin"/)
    expect(xml.match(/OLD|MERGEFIELD Name/g)).toHaveLength(2)
  })

  it('a field whose result holds a tracked change keeps both around the change', async () => {
    const outcome = await editAndSave(
      table([
        `${run('Name ')}` +
          field(
            'MERGEFIELD Name',
            `<w:del w:id="7" w:author="A"><w:r><w:delText>Ada</w:delText></w:r></w:del>` +
              `<w:ins w:id="8" w:author="A">${run('Grace')}</w:ins>`,
          ),
      ]),
      typeAt('Name'),
    )
    expect(saved(outcome).xml).toMatch(
      /MERGEFIELD Name.*separate.*<w:del .*Ada<\/w:delText>.*<\/w:del><w:ins .*Grace.*<\/w:ins>.*fldCharType="end"/,
    )
  })

  it('a form field in a header is read as its text, and the text after it stays', async () => {
    const text = field('FORMTEXT', run('Ada')).replace(
      'w:fldCharType="begin"/>',
      'w:fldCharType="begin"><w:ffData><w:name w:val="F"/><w:textInput/></w:ffData></w:fldChar>',
    )
    const { headerParas } = await parseDocx(
      await buildDocx({
        bodyXml: `<w:p>${run('Text')}</w:p>`,
        headerXml: `<w:p>${run('Name ')}${text}${run(' tail')}</w:p>`,
      }),
    )
    expect(headerParas!.map((p) => p.runs.map((r) => r.text).join(''))).toEqual(['Name Ada tail'])
  })

  it('a field without a result after a self-closing simple field is kept', async () => {
    const out = saved(
      await editAndSave(
        table([`${run('Name ')}<w:fldSimple w:instr=" XE &quot;Dog&quot; "/>${mergeNoResult}`]),
        typeAt('Name'),
      ),
    )
    expect(out.xml).toContain('MERGEFIELD "Nome"')
  })

  it('an index entry deleted from a paragraph is not written back', async () => {
    const xe =
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
      '<w:r><w:instrText xml:space="preserve"> XE "Dog" </w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
    const out = saved(
      await editAndSave(table([`${run('Dogs')}${xe}${run(' bark')}`]), (editor) => {
        let at = -1
        editor.state.doc.descendants((node, pos) => {
          if (node.type.name === 'docXeMark') at = pos
        })
        editor.view.dispatch(editor.state.tr.delete(at, at + 1))
      }),
    )
    expect(out.xml).not.toContain('XE')
  })
})
