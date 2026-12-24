// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-export-lifecycle.md, What an export leaves out
import { expect, it } from 'vitest'
import { parseDocx } from '../src/index'
import { visibleXml } from '../src/parse-fields'
import { buildDocx } from './helpers/build-docx'

const STYLES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  '<w:style w:type="character" w:styleId="Secret"><w:name w:val="Secret"/>' +
  '<w:rPr><w:vanish/></w:rPr></w:style></w:styles>'

const run = (text: string, rPr = '') =>
  `<w:r>${rPr && `<w:rPr>${rPr}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`
const tracked = (tag: string, content: string) =>
  `<w:${tag} w:id="9" w:author="Ann">${content}</w:${tag}>`
const field = (code: string, result: string) =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> ${code} </w:instrText></w:r>` +
  `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${run(result)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`
/** what stays is KEPT; everything else is deleted, moved away or hidden */
const mixed =
  run('KEPT') +
  tracked('del', '<w:r><w:delText>DELETED</w:delText></w:r>') +
  run('HIDDEN', '<w:vanish/>') +
  run('STYLED', '<w:rStyle w:val="Secret"/>') +
  tracked('moveFrom', run('MOVED')) +
  tracked('ins', run('KEPT')) +
  run('KEPT', '<w:vanish w:val="0"/>') +
  run('KEPT', '<w:rPrChange w:id="8" w:author="Ann"><w:rPr><w:vanish/></w:rPr></w:rPrChange>')
const box =
  '<w:r><w:pict xmlns:v="urn:schemas-microsoft-com:vml"><v:shape style="width:120pt;height:60pt">' +
  `<v:textbox><w:txbxContent><w:p>${mixed}</w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r>`

const blockOf = async (paragraph: string) =>
  (await parseDocx(await buildDocx({ bodyXml: `<w:p>${paragraph}</w:p>`, stylesXml: STYLES })))
    .blocks[0]!

const KEPT = 'KEPTKEPTKEPTKEPT'

it('text boxes, captions and form lines leave out deleted, moved-away and hidden text', async () => {
  const caption = await blockOf(field('SEQ Figure', '1') + mixed)
  expect(caption.previewText).toBe(`1${KEPT}`)
  expect(caption.fieldDisplay?.left).toBe(`1${KEPT}`)
  expect(caption.fieldDisplay?.runs?.map((r) => r.text).join('')).toBe(`1${KEPT}`)
  expect(caption.hiddenText).toBe(true)

  const boxed = await blockOf(mixed + box)
  expect(boxed.type).toBe('passthrough')
  expect(boxed.previewText).not.toMatch(/DELETED|HIDDEN|STYLED|MOVED/)
  expect(boxed.previewText).toContain(KEPT)
  expect(JSON.stringify(boxed.strayRuns ?? [])).not.toMatch(/DELETED|HIDDEN|STYLED|MOVED/)
  expect(boxed.hiddenText).toBe(true)

  // nothing hidden: no mark
  expect((await blockOf(field('SEQ Figure', '1') + run(' site'))).hiddenText).toBeUndefined()
  // a field line whose whole text is hidden shows nothing, not its label
  const hidden = await blockOf(field('SEQ Figure', '') + run('ALL', '<w:vanish/>'))
  expect(hidden.fieldDisplay).toMatchObject({ kind: 'text', left: '' })
})

it('what is nested in a hidden run keeps its own visibility', () => {
  const { xml } = visibleXml(
    `<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>A</w:t>${run('B')}</w:r></w:p>`,
  )
  expect(xml).not.toContain('>A<')
  expect(xml).toContain('>B<')
})
