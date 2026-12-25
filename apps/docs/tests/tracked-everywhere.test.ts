// SPDX-License-Identifier: Apache-2.0
// Accept All and Reject All in every place a Word file keeps tracked changes
// (docs-word-fidelity.md, 10).
import { countTrackedChangesXml } from '@gladoffice/docx-engine'
import { placesLeft } from '@gladoffice/docs-core/editor/unsettled-changes'
import { t } from '@gladoffice/docs-core/i18n/locale'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { handleRevision, type ReviewContext } from '../src/renderer/review-actions'
import { editAndSave, run, saved } from './helpers/checked-save'

const W =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const by = 'w:id="9" w:author="Bob" w:date="2026-12-01T00:00:00Z"'
const ins = `<w:ins ${by}>${run('new')}</w:ins>`
const del = `<w:del ${by}><w:r><w:delText>old</w:delText></w:r></w:del>`
const both = `<w:p>${run('Kept')}${ins}${del}</w:p>`
const bold = `<w:rPr><w:b/><w:rPrChange ${by}><w:rPr/></w:rPrChange></w:rPr>`
const table = (cell: string, grid = '', row = '') =>
  `<w:tbl><w:tblPr><w:tblW w:w="900" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="900"/>${grid}</w:tblGrid>` +
  `<w:tr>${row}<w:tc><w:tcPr><w:tcW w:w="900" w:type="dxa"/></w:tcPr>${cell}</w:tc></w:tr></w:tbl>`
const part = (name: string, inner: string) => ({
  path: `word/${name}.xml`,
  xml: `<w:${name} ${W}>${inner}</w:${name}>`,
  contentType: `application/vnd.openxmlformats-officedocument.wordprocessingml.${name}+xml`,
})
const rel = (name: string) =>
  `<Relationship Id="rId_${name}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${name}" Target="${name}.xml"/>`
const box = (text: string) =>
  '<w:p><w:r><mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice Requires="wps"><w:drawing><wp:inline><wp:extent cx="1800000" cy="900000"/><wp:docPr id="5" name="Box"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1800000" cy="900000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr>' +
  `<wps:txbx><w:txbxContent>${text}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></mc:Choice></mc:AlternateContent></w:r></w:p>`
const sect = `<w:sectPr><w:pgSz w:w="9000" w:h="12000"/><w:sectPrChange ${by}><w:sectPr><w:pgSz w:w="8000" w:h="12000"/></w:sectPr></w:sectPrChange></w:sectPr>`
const PLAIN = `<w:p>${run('Text')}</w:p>`

type Options = Parameters<typeof buildDocx>[0]
const notes = (kind: string): Options => ({
  bodyXml: `<w:p>${run('Text')}<w:r><w:${kind}Reference w:id="2"/></w:r></w:p>`,
  extraParts: [part(`${kind}s`, `<w:${kind} w:id="2">${both}</w:${kind}>`)],
  extraRels: rel(`${kind}s`),
})

const PLACES: Record<string, Options> = {
  header: { bodyXml: PLAIN, headerXml: both },
  'footer table': { bodyXml: PLAIN, footerXml: table(both) + '<w:p/>' },
  footnote: notes('footnote'),
  endnote: notes('endnote'),
  comment: {
    bodyXml: `<w:p><w:commentRangeStart w:id="2"/>${run('Text')}<w:commentRangeEnd w:id="2"/><w:r><w:commentReference w:id="2"/></w:r></w:p>`,
    extraParts: [part('comments', `<w:comment w:id="2" w:author="Ann">${both}</w:comment>`)],
    extraRels: rel('comments'),
  },
  'text box': { bodyXml: PLAIN + box(both) + PLAIN },
  'content control': {
    bodyXml: `<w:sdt><w:sdtPr><w:id w:val="4"/></w:sdtPr><w:sdtContent>${both}</w:sdtContent></w:sdt>${PLAIN}`,
  },
  'nested table': { bodyXml: table(table(both) + '<w:p/>') + PLAIN },
  'last section': { bodyXml: PLAIN, sectPrXml: sect },
  'earlier section': { bodyXml: `<w:p><w:pPr>${sect}</w:pPr>${run('One')}</w:p>${PLAIN}` },
  'table grid': {
    bodyXml:
      table(
        PLAIN,
        '<w:tblGridChange w:id="9"><w:tblGrid><w:gridCol w:w="800"/></w:tblGrid></w:tblGridChange>',
      ) + PLAIN,
  },
  'row exception': {
    bodyXml:
      table(
        PLAIN,
        '',
        `<w:tblPrEx><w:jc w:val="center"/><w:tblPrExChange ${by}><w:tblPrEx/></w:tblPrExChange></w:tblPrEx>`,
      ) + PLAIN,
  },
  style: {
    bodyXml: PLAIN,
    extraStylesXml: `<w:style w:type="paragraph" w:styleId="Mine"><w:name w:val="Mine"/>${bold}</w:style>`,
  },
}

const IN_BODY = new Set([
  'text box',
  'nested table',
  'last section',
  'earlier section',
  'table grid',
  'row exception',
])

/** every tracked change left in the file, by its part */
async function left(bytes: Uint8Array): Promise<Record<string, number>> {
  const zip = await JSZip.loadAsync(bytes)
  const out: Record<string, number> = {}
  for (const file of Object.values(zip.files)) {
    if (!/^word\/.*\.xml$/.test(file.name)) continue
    const count = countTrackedChangesXml(await file.async('string'))
    if (count) out[file.name] = count
  }
  return out
}

for (const action of ['accept', 'reject'] as const) {
  const all = action === 'accept' ? 'appAllRevisionsAccepted' : 'appAllRevisionsRejected'

  for (const [name, options] of Object.entries(PLACES))
    it(`${action} all never says all while the file keeps a change: ${name}`, async () => {
      let status = ''
      let places: string[] = []
      const outcome = await editAndSave(options, (editor, parsed) => {
        const setStatus = (text: string) => (status = text)
        const ctx = { editor, doc: { parsed }, setStatus, dirtyRef: { current: false } }
        handleRevision(ctx as unknown as ReviewContext, action, true)
        places = placesLeft(editor.state.doc, parsed)
      })
      const kept = Object.keys(await left(saved(outcome).bytes)).length > 0
      expect(status).toBe(t(kept ? 'appRevisionsLeft' : all))
      expect(places).toHaveLength(kept ? 1 : 0)
      expect(places.join()).toMatch(
        !kept ? /^$/ : IN_BODY.has(name) ? /^the body/ : new RegExp(`^${name.split(' ')[0]}`),
      )
    })
}
