// SPDX-License-Identifier: Apache-2.0
// Fields and comment ranges survive typing into their paragraph or table cell
// (docs/spec/docs-source-roundtrip.md, Fields and comment ranges stay): the real-file round
// trip (tools/roundtrip) found them lost, so the field guard refused the save.
import { describe, expect, it } from 'vitest'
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

  it('typing into a table cell keeps an IF field and the field nested in it', async () => {
    const out = saved(await editAndSave(table([`${run('Is ')}${ifField}`]), typeAt('Is')))
    expect(out.xml).toContain('typed')
    expect(out.xml.match(/fldCharType="begin"/g)).toHaveLength(2)
    expect(out.xml).toMatch(/> IF <.*=A1.*&gt; 2 "yes" "no".*yes/)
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
})

describe('comment ranges survive typing', () => {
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
})
