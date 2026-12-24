// SPDX-License-Identifier: Apache-2.0
// What Accept All and Reject All say when the file keeps tracked changes (docs-word-fidelity.md, 10).
import { parseDocx } from '@gladoffice/docx-engine'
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
      )
    }),
  )
  return { status, left: /<w:(?:ins|del|tblPrChange|tcPrChange)\b/.test(xml) }
}

for (const action of ['accept', 'reject'] as const) {
  const all = action === 'accept' ? 'appAllRevisionsAccepted' : 'appAllRevisionsRejected'

  it(`${action} all says all when the file keeps no change`, async () => {
    for (const body of [
      PLAIN,
      table('', ''),
      `<w:p>${mark}${inserted}</w:p><w:p>${run('Tail')}</w:p>`,
      `<w:p>${mark}${run('Text ')}${inserted}</w:p><w:p>${run('Tail')}</w:p>`,
    ])
      expect(await said(body, action)).toEqual({ status: t(all), left: false })
  })

  it(`${action} all names what stays: marks in a cell, table and cell properties`, async () => {
    for (const body of [
      table('', '').replace('<w:p>', `<w:p>${mark}`),
      table(`<w:tblPrChange ${by}><w:tblPr/></w:tblPrChange>`, ''),
      table('', `<w:tcPrChange ${by}><w:tcPr/></w:tcPrChange>`),
    ])
      expect(await said(body, action)).toEqual({ status: t('appRevisionsLeft'), left: true })
  })
}
