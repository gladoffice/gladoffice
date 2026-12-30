// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-source-roundtrip.md, Fields and comment ranges stay: the changes on the parts of
// a link field, and on the reference of a comment, keep their own dates in an edited paragraph.
import type { Editor } from '@tiptap/core'
import { expect, it } from 'vitest'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const mark = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
const change = (id: number, inner: string) =>
  `<w:ins w:id="${id}" w:author="Ann" w:date="2023-03-1${id}T00:00:00Z">${inner}</w:ins>`
const PARTS = {
  'a link field':
    change(2, mark('begin')) +
    change(3, '<w:r><w:instrText>HYPERLINK "https://new.example/"</w:instrText></w:r>') +
    change(4, mark('separate') + run('E-mail') + mark('end')),
  'a comment':
    '<w:commentRangeStart w:id="0"/>' +
    run('E-mail') +
    '<w:commentRangeEnd w:id="0"/>' +
    change(8, '<w:r><w:commentReference w:id="0"/></w:r>'),
}
const COMMENTS =
  '<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:comment w:id="0" w:author="Ann"><w:p><w:r><w:t>Note</w:t></w:r></w:p></w:comment></w:comments>'

const type = (behind: string) => (editor: Editor) =>
  editor.view.dispatch(editor.state.tr.insertText('!', after(editor, behind)))
const EDITS: [string, (editor: Editor) => void, (xml: string) => string][] = [
  ['typing beside it', type('more.'), (xml) => xml.replace('more.', 'more.!')],
  ['typing in it', type('E-m'), (xml) => xml.replace('E-m', 'E-m!')],
  [
    'another alignment',
    (editor) => {
      editor.commands.updateAttributes('docParagraph', { align: 'center' })
    },
    (xml) => xml.replace('<w:p>', '<w:p><w:pPr><w:jc w:val="center"/></w:pPr>'),
  ],
]

it.each(
  Object.entries(PARTS).flatMap(([part, xml]) =>
    EDITS.map(([edit, act, wanted]) => ({ part, xml, edit, act, wanted })),
  ),
)('$edit keeps the changes on the parts of $part apart', async ({ xml, act, wanted }) => {
  const bodyXml = `<w:p>${run('See ')}${xml}${run(' for more.')}</w:p>`
  const outcome = await editAndSave(
    {
      bodyXml,
      extraParts: [
        {
          path: 'word/comments.xml',
          xml: COMMENTS,
          contentType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml',
        },
      ],
      extraRels:
        '<Relationship Id="c1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>',
    },
    act,
  )
  expect(saved(outcome).xml.replace(/ w14:paraId="[^"]*"/g, '')).toBe(`<w:body>${wanted(bodyXml)}`)
})
