// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import {
  getSlideComments,
  addSection,
  addSlideComment,
  createBlankPptx,
  deleteSlideComment,
  duplicateSlide,
  openPptx,
  savePptx,
  setSlideNotes,
  resolveTarget,
  mergeSlideFromPptx,
  copySlide,
  pasteSlide,
  type OpenedPptx,
} from '../../src/glad'
import { appendRelationship } from '../../src/part-registry'

const deck = async () => openPptx(await createBlankPptx())
const saved = async (o: OpenedPptx) => openPptx(await savePptx(o))
function part(o: OpenedPptx, path: string, type: string) {
  const rel = [...o.archive.readRels(path).values()].find((r) => r.type.endsWith('/' + type))!
  return resolveTarget(path, rel.target)
}
it("copied comments advance each author's index", async () => {
  const o = await deck()
  for (const author of ['Lee', 'Lin', 'Lee']) addSlideComment(o, 0, { author, text: 'Check' })
  duplicateSlide(o, 0)
  duplicateSlide(o, 1)
  const r = await saved(o)
  expect(r.deck.slides.map((s) => getSlideComments(r.archive, s.path).map((c) => c.idx))).toEqual([
    [1, 1, 2],
    [3, 2, 4],
    [5, 3, 6],
  ])
  expect(r.archive.readText('ppt/commentAuthors.xml')).toMatch(
    /Lee[^>]*lastIdx="6".*Lin[^>]*lastIdx="3"/s,
  )
})
it('an author with an extension, as PowerPoint writes it, is found and counted', async () => {
  const o = await deck()
  addSlideComment(o, 0, { author: 'Lee', text: 'Check' })
  const authors = 'ppt/commentAuthors.xml'
  const xml = o.archive.readText(authors)!
  const ext = '<p:extLst><p:ext uri="{19B8F6BF-5375-455C-9EA6-DF929625EA0E}"/></p:extLst>'
  o.archive.entries.set(
    authors,
    Buffer.from(xml.replace(/(<p:cmAuthor [^>]*)\/>/, (_, tag) => `${tag}>${ext}</p:cmAuthor>`)),
  )
  duplicateSlide(o, 0)
  addSlideComment(o, 0, { author: 'Lee', text: 'Again' })
  const r = await saved(o)
  expect(r.deck.slides.map((s) => getSlideComments(r.archive, s.path).map((c) => c.idx))).toEqual([
    [1, 3],
    [2],
  ])
  const after = r.archive.readText(authors)!
  expect(after.match(/<p:cmAuthor /g)).toHaveLength(1)
  expect(after).toMatch(/lastIdx="3"[^>]*><p:extLst>/)
})
it('copied threads keep replies under fresh comment ids', async () => {
  const o = await deck()
  const path = o.deck.slides[0]!.path
  appendRelationship(
    o.archive,
    path,
    'http://schemas.microsoft.com/office/2018/10/relationships/comments',
    '../comments/modernComment1.xml',
  )
  const xml =
    '<p188:cmLst><p188:cm id="{C}" authorId="{A}"><p188:replyLst><p188:reply id="{R}" authorId="{A}"/></p188:replyLst></p188:cm></p188:cmLst>'
  o.archive.entries.set('ppt/comments/modernComment1.xml', Buffer.from(xml))
  duplicateSlide(o, 0)
  const r = await saved(o)
  expect(r.archive.readText(part(r, path, 'comments'))).toBe(xml)
  const copy = r.archive.readText(part(r, r.deck.slides[1]!.path, 'comments'))!
  expect(copy).toMatch(
    /<p188:cm id="\{[A-F0-9-]{36}\}" authorId="\{A\}"><p188:replyLst><p188:reply id="\{[A-F0-9-]{36}\}" authorId="\{A\}"/,
  )
  expect(new Set(copy.match(/ id="[^"]+"/g)).size).toBe(2)
})
it('deleting a copied comment leaves the original', async () => {
  const o = await deck()
  addSlideComment(o, 0, { author: 'Lin', text: 'Keep me' })
  duplicateSlide(o, 0)
  const [comment] = getSlideComments(o.archive, o.deck.slides[1]!.path)
  expect(deleteSlideComment(o, 1, comment!)).toBe(true)
  const r = await saved(o)
  expect(r.archive.readText(part(r, r.deck.slides[0]!.path, 'comments'))).toContain('Keep me')
})
it('a duplicate has its own modern comments and tags', async () => {
  const o = await deck()
  const path = o.deck.slides[0]!.path
  for (const [type, file, xml] of [
    [
      'http://schemas.microsoft.com/office/2018/10/relationships/comments',
      'comments/modernComment1.xml',
      '<p188:cmLst/>',
    ],
    [
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships/tags',
      'tags/tag1.xml',
      '<p:tagLst/>',
    ],
  ] as const) {
    appendRelationship(o.archive, path, type, '../' + file)
    o.archive.entries.set('ppt/' + file, Buffer.from(xml))
  }
  duplicateSlide(o, 0)
  const r = await saved(o)
  for (const type of ['comments', 'tags']) {
    const a = part(r, path, type),
      b = part(r, r.deck.slides[1]!.path, type)
    expect(b).not.toBe(a)
    expect(r.archive.readText(b)).toBe(r.archive.readText(a))
  }
})
for (const action of ['duplicate', 'paste', 'merge']) {
  it(`a ${action} keeps its notes and links them to the copy and the same master`, async () => {
    const o = await deck()
    setSlideNotes(o, 0, 'Speaker')
    if (action === 'duplicate') duplicateSlide(o, 0)
    else if (action === 'paste') pasteSlide(o, 0, copySlide(o, 0)!)
    else await mergeSlideFromPptx(o, await savePptx(o))
    const r = await saved(o)
    const [first, second] = r.deck.slides
    const a = part(r, first!.path, 'notesSlide'),
      b = part(r, second!.path, 'notesSlide')
    expect(b).not.toBe(a)
    expect(r.archive.readText(b)).toContain('Speaker')
    expect(part(r, b, 'slide')).toBe(second!.path)
    expect(part(r, b, 'notesMaster')).toBe(part(r, a, 'notesMaster'))
  })
}
it('a duplicate follows its original in the section', async () => {
  const o = await deck()
  duplicateSlide(o, 0)
  addSection(o, 0, 'First')
  addSection(o, 1, 'Next')
  duplicateSlide(o, 0)
  const xml = (await saved(o)).archive.readText('ppt/presentation.xml')!
  const ids = (prefix: string) =>
    Array.from(xml.matchAll(new RegExp(`<${prefix}:sldId id="(\\d+)"`, 'g')), (m) => m[1])
  expect(ids('p14')).toEqual(ids('p'))
  expect(xml.split('name="Next"')[0]!.match(/<p14:sldId /g)).toHaveLength(2)
})

it('a link to a slide stays in the deck, and points at a part that is there in another one', async () => {
  const o = await deck()
  duplicateSlide(o, 0)
  duplicateSlide(o, 0)
  const [first, , third] = o.deck.slides
  appendRelationship(
    o.archive,
    first!.path,
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide',
    third!.path.split('/').pop()!,
  )
  const copy = duplicateSlide(o, 0)!
  expect(part(o, copy.path, 'slide')).toBe(third!.path)
  const other = await deck()
  const pasted = pasteSlide(other, 0, copySlide(o, 0)!)!
  const target = part(other, pasted.path, 'slide')
  expect(other.archive.entries.has(target)).toBe(true)
  expect(other.deck.slides.map((slide) => slide.path)).not.toContain(target)
})
