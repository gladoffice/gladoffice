// SPDX-License-Identifier: Apache-2.0
// The true time of a comment beside its clock time (docs/spec/docs-review-ui.md)
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { parseDocx, saveDocx, type CommentInfo } from '../../src/index'
import { buildDocx } from '../helpers/build-docx'

const MS = 'http://schemas.microsoft.com/office'
const WML = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
const part = (name: string, root: string, ns: string, body: string) => ({
  path: `word/${name}.xml`,
  xml: `<?xml version="1.0"?><${root} ${ns}>${body}</${root}>`,
  contentType: `${WML}.${name}+xml`,
})
const anchor = (id: string) =>
  `<w:p><w:r><w:t>text</w:t></w:r><w:r><w:commentReference w:id="${id}"/></w:r></w:p>`

/** as in testComment.docx, which Word wrote at 10:57 in UTC+8; comment 1 is of an older Word */
const wordFile = (settings = '') =>
  buildDocx({
    bodyXml: anchor('0') + anchor('1') + anchor('2'),
    extraRels:
      `<Relationship Id="rId41" Type="${MS}/2016/09/relationships/commentsIds" Target="commentsIds.xml"/>` +
      `<Relationship Id="rId42" Type="${MS}/2018/08/relationships/commentsExtensible" Target="commentsExtensible.xml"/>` +
      '<Relationship Id="rId43" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>',
    extraParts: [
      ...(settings ? [part('settings', 'w:settings', W_NS, settings)] : []),
      part(
        'comments',
        'w:comments',
        `${W_NS} xmlns:w14="${MS}/word/2010/wordml"`,
        '<w:comment w:id="0" w:author="poi" w:date="2021-05-20T10:57:00Z"><w:p w14:paraId="61B76416"/><w:p w14:paraId="7AD47A87"><w:r><w:t>one</w:t></w:r></w:p></w:comment>' +
          '<w:comment w:id="1" w:author="poi" w:date="2021-05-20T10:58:00Z"><w:p w14:paraId="0000000B"><w:r><w:t>two</w:t></w:r></w:p></w:comment>',
      ),
      part('commentsIds', 'w16cid:commentsIds', `xmlns:w16cid="${MS}/word/2016/wordml/cid"`, IDS),
      part(
        'commentsExtensible',
        'w16cex:commentsExtensible',
        `xmlns:w16cex="${MS}/word/2018/wordml/cex"`,
        TIME,
      ),
    ],
  })
const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const IDS =
  '<w16cid:commentId w16cid:paraId="7AD47A87" w16cid:durableId="2450BF26"/><w16cid:commentId w16cid:paraId="0000000B" w16cid:durableId="10000001"/>'
const TIME =
  '<w16cex:commentExtensible w16cex:durableId="2450BF26" w16cex:dateUtc="2021-05-20T02:57:00Z"><w16cex:extLst/></w16cex:commentExtensible>'

const added: CommentInfo = {
  id: '2',
  author: 'User',
  date: '2026-12-24T09:34:05Z',
  dateUtc: '2026-12-24T01:34:05Z',
  text: 'three',
  paraId: '10000001',
}

async function save(file: Uint8Array, comments: CommentInfo[]) {
  const doc = await parseDocx(file)
  const plan = doc.blocks.map((block) => ({
    kind: 'original' as const,
    docxIndex: block.docxIndex!,
  }))
  const saved = await saveDocx(doc, plan, { comments })
  const zip = await JSZip.loadAsync(saved)
  return { saved, xml: async (path: string) => (await zip.file(path)?.async('string')) ?? '' }
}

it('reads the true time Word wrote beside a clock time', async () => {
  const { comments } = await parseDocx(await wordFile())
  expect(comments.map(({ date, dateUtc }) => [date, dateUtc])).toEqual([
    ['2021-05-20T10:57:00Z', '2021-05-20T02:57:00Z'],
    ['2021-05-20T10:58:00Z', undefined],
  ])
})

it('a new comment joins the times of the file, which stay as they were', async () => {
  const file = await wordFile()
  const { comments } = await parseDocx(file)
  const { saved, xml } = await save(file, [...comments, added])
  // 10000001 is taken by comment 1
  expect(await xml('word/commentsIds.xml')).toContain(
    `${IDS}<w16cid:commentId w16cid:paraId="10000001" w16cid:durableId="10000002"/></`,
  )
  expect(await xml('word/commentsExtensible.xml')).toContain(
    `${TIME}<w16cex:commentExtensible w16cex:durableId="10000002" w16cex:dateUtc="2026-12-24T01:34:05Z"/></`,
  )
  expect((await parseDocx(saved)).comments).toMatchObject([...comments, added])
})

it('an edited comment keeps its times', async () => {
  const file = await wordFile()
  const [first, second] = (await parseDocx(file)).comments
  const { xml } = await save(file, [{ ...first!, text: 'other\nlines\nof it' }, second!])
  expect(await xml('word/commentsIds.xml')).toContain(`>${IDS}</`)
  expect(await xml('word/commentsExtensible.xml')).toContain(`>${TIME}</`)
})

it('the first comment of a file brings the parts its time needs, once', async () => {
  const file = await buildDocx({ bodyXml: anchor('2') })
  const { saved, xml } = await save(file, [{ ...added, paraId: undefined }])
  const again = await save(saved, (await parseDocx(saved)).comments)
  for (const read of [xml, again.xml]) {
    expect(await read('word/comments.xml')).toContain('w:date="2026-12-24T09:34:05Z"')
    const [rels, types] = [
      await read('word/_rels/document.xml.rels'),
      await read('[Content_Types].xml'),
    ]
    for (const name of ['commentsExtended', 'commentsIds', 'commentsExtensible']) {
      expect(rels.split(`Target="${name}.xml"`)).toHaveLength(2)
      expect(types.split(`PartName="/word/${name}.xml"`)).toHaveLength(2)
    }
    const ids = [...rels.matchAll(/ Id="([^"]+)"/g)].map((match) => match[1])
    expect(new Set(ids).size).toBe(ids.length)
  }
  expect((await parseDocx(again.saved)).comments).toMatchObject([{ dateUtc: added.dateUtc }])
})

it.each([
  ['without the ids', 'commentsIds'],
  ['without the times', 'commentsExtensible'],
])('a file %s is read by its clock times, and a new comment gets its own', async (_name, gone) => {
  const zip = await JSZip.loadAsync(await wordFile())
  zip.remove(`word/${gone}.xml`)
  const file = await zip.generateAsync({ type: 'uint8array' })
  const { comments } = await parseDocx(file)
  expect(comments.map(({ dateUtc }) => dateUtc)).toEqual([undefined, undefined])
  const { saved } = await save(file, [...comments, added])
  expect((await parseDocx(saved)).comments.map(({ dateUtc }) => dateUtc)).toEqual([
    undefined,
    undefined,
    added.dateUtc,
  ])
})

it("a time of a comment that is gone is nobody else's", async () => {
  const zip = await JSZip.loadAsync(await wordFile())
  const xml = await zip.file('word/comments.xml')!.async('string')
  zip.file('word/comments.xml', xml.replace(/<w:comment w:id="0".*?<\/w:comment>/, ''))
  const { comments } = await parseDocx(await zip.generateAsync({ type: 'uint8array' }))
  expect(comments).toMatchObject([{ id: '1' }])
  expect(comments[0]!.dateUtc).toBeUndefined()
})

it('a comment without a true time adds no part', async () => {
  const { xml } = await save(await buildDocx({ bodyXml: anchor('2') }), [
    { ...added, dateUtc: undefined },
  ])
  expect(await xml('word/_rels/document.xml.rels')).not.toMatch(/commentsIds|commentsExtens/)
})

it('a file that keeps no dates gets no true time either', async () => {
  const file = await wordFile('<w:removeDateAndTime/>')
  const { xml } = await save(file, [...(await parseDocx(file)).comments, added])
  expect((await xml('word/comments.xml')) + (await xml('word/commentsExtensible.xml'))).not.toMatch(
    /w:date=|dateUtc=/,
  )
})
