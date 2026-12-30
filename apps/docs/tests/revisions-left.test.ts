// SPDX-License-Identifier: Apache-2.0
// What Accept All and Reject All say when the file keeps tracked changes (docs-word-fidelity.md, 10).
import { placesLeft } from '@gladoffice/docs-core/editor/unsettled-changes'
import { parseDocx } from '@gladoffice/docx-engine'
import { applyRevisionSelection } from '@gladoffice/docs-core/ai/revision-ops'
import { collectRevisions } from '@gladoffice/docs-core/editor/revisions'
import { t } from '@gladoffice/docs-core/i18n/locale'
import type { Editor } from '@tiptap/core'
import { expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { handleRevision, type ReviewContext } from '../src/renderer/review-actions'
import { editAndSave, run, saved } from './helpers/checked-save'

const by = 'w:id="9" w:author="Bob" w:date="2026-12-01T00:00:00Z"'
const inserted = `<w:ins ${by}>${run('new')}</w:ins>`
const mark = `<w:pPr><w:rPr><w:ins ${by}/></w:rPr></w:pPr>`
const table = (tblPr: string, tcPr: string) =>
  `<w:tbl><w:tblPr><w:tblW w:w="900" w:type="dxa"/>${tblPr}</w:tblPr><w:tblGrid><w:gridCol w:w="900"/></w:tblGrid>` +
  `<w:tr><w:tc><w:tcPr><w:tcW w:w="900" w:type="dxa"/>${tcPr}</w:tcPr><w:p>${run('cell')}${inserted}</w:p></w:tc></w:tr></w:tbl><w:p>${run('Tail')}</w:p>`
const PLAIN = `<w:p>${run('Text ')}${inserted}</w:p>`

async function said(body: string, action: 'accept' | 'reject') {
  const doc = { parsed: await parseDocx(await buildDocx({ bodyXml: body })) }
  let status = ''
  const { xml } = saved(
    await editAndSave(body, (editor: Editor) => {
      const setStatus = (text: string) => (status = text)
      handleRevision(
        { editor, doc, setStatus, dirtyRef: { current: false } } as unknown as ReviewContext,
        action,
        true,
        placesLeft,
      )
    }),
  )
  return { status, left: /<w:(?:ins|del|\w+Change)\b/.test(xml) }
}

it('a rejected change without a way back is not counted as rejected', async () => {
  const body = table(
    '',
    `<w:gridSpan w:val="2"/><w:tcPrChange ${by}><w:tcPr><w:tcW w:w="900" w:type="dxa"/></w:tcPr></w:tcPrChange>`,
  ).replace('<w:gridCol w:w="900"/>', '$&$&')
  let answers: unknown[] = []
  await editAndSave(body, (editor: Editor) => {
    const reject = () => applyRevisionSelection(editor, { all: true }, 'reject')
    answers = [collectRevisions(editor.state.doc).length, reject(), reject()]
  })
  const [listed, first, again] = answers
  expect(listed).toBe(2)
  expect(first).toMatchObject({ entries: [{ kind: 'ins' }] })
  expect(again).toHaveProperty('error')
})

for (const action of ['accept', 'reject'] as const) {
  const all = action === 'accept' ? 'appAllRevisionsAccepted' : 'appAllRevisionsRejected'

  it(`${action} all says all when the file keeps no change`, async () => {
    for (const body of [
      PLAIN,
      table('', ''),
      table(`<w:tblPrChange ${by}><w:tblPr/></w:tblPrChange>`, ''),
      table('', `<w:tcPrChange ${by}><w:tcPr/></w:tcPrChange>`),
      table('', '').replace('<w:p>', `<w:p>${mark}`),
      `<w:p>${mark}${inserted}</w:p><w:p>${run('Tail')}</w:p>`,
      `<w:p>${mark}${run('Text ')}${inserted}</w:p><w:p>${run('Tail')}</w:p>`,
    ])
      expect(await said(body, action)).toEqual({ status: t(all), left: false })
  })

  it(`${action} all names what stays: a section's page setup and a table's grid`, async () => {
    for (const body of [
      `<w:p><w:pPr><w:sectPr><w:pgSz w:w="9000" w:h="12000"/><w:sectPrChange ${by}><w:sectPr/></w:sectPrChange></w:sectPr></w:pPr>${run('One')}</w:p><w:p>${run('Tail')}</w:p>`,
      table('', '').replace(
        '</w:tblGrid>',
        '<w:tblGridChange w:id="9"><w:tblGrid/></w:tblGridChange></w:tblGrid>',
      ),
    ])
      expect(await said(body, action)).toEqual({ status: t('appRevisionsLeft'), left: true })
  })
}
