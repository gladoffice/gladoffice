// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import {
  getSlideComments,
  addElement,
  deleteElement,
  elementSpid,
  groupElements,
  addSection,
  addSlideComment,
  createBlankPptx,
  deleteSlide,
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

const authors = 'ppt/authors.xml'
const reviewer = '<p188:author id="{A}" name="Lee" userId="lee" providerId="AD"/>'
function thread(o: OpenedPptx, id = 3) {
  const path = o.deck.slides[0]!.path
  appendRelationship(
    o.archive,
    path,
    'http://schemas.microsoft.com/office/2018/10/relationships/comments',
    '../comments/modernComment_1.xml',
  )
  o.archive.entries.set(authors, Buffer.from('<p188:authorLst>' + reviewer + '</p188:authorLst>'))
  o.archive.entries.set(
    'ppt/comments/modernComment_1.xml',
    Buffer.from(
      '<p188:cmLst><p188:cm id="{C}" authorId="{A}"><ac:txMkLst><pc:docMk/><pc:sldMk sldId="256"/>' +
        `<ac:spMk id="${id}"/><ac:txMk cp="0" len="2"/></ac:txMkLst>` +
        '<p188:replyLst><p188:reply id="{R}" authorId="{A}"/></p188:replyLst></p188:cm></p188:cmLst>',
    ),
  )
}
const commentsOf = (o: OpenedPptx, i: number) =>
  o.archive.readText(part(o, o.deck.slides[i]!.path, 'comments'))!
it('duplicate points the thread at the copy', async () => {
  const o = await deck()
  thread(o)
  duplicateSlide(o, 0)
  expect(commentsOf(await saved(o), 1)).toContain('sldId="257"')
})
it('paste merges reviewers and renews thread ids', async () => {
  const o = await deck(),
    src = await deck()
  thread(src)
  o.archive.entries.set(
    authors,
    Buffer.from('<p188:authorLst>' + reviewer.replace('lee', 'other') + '</p188:authorLst>'),
  )
  const bundle = copySlide(src, 0)!
  pasteSlide(o, 0, bundle)
  pasteSlide(o, 1, bundle)
  const r = await saved(o)
  const xml = r.archive.readText(authors)!
  expect(xml.match(/<p188:author /g)).toHaveLength(2)
  const id = /<p188:author id="([^"]+)"[^>]*userId="lee"/.exec(xml)![1]
  expect(id).not.toBe('{A}')
  for (const i of [1, 2]) {
    const copy = commentsOf(r, i)
    expect(copy).toContain(`sldId="${256 + i}"`)
    expect(copy.split(`authorId="${id}"`)).toHaveLength(3)
    expect(copy).not.toMatch(/\{[CR]\}/)
  }
})
it('paste advances classic indexes by reviewer', async () => {
  const o = await deck(),
    src = await deck()
  addSlideComment(o, 0, { author: 'Lin', text: 'Hi' })
  addSlideComment(src, 0, { author: 'Lee', text: 'Hello' })
  addSlideComment(src, 0, { author: 'Lin', text: 'Again' })
  pasteSlide(o, 0, copySlide(src, 0)!)
  const r = await saved(o)
  expect(getSlideComments(r.archive, r.deck.slides[1]!.path)).toMatchObject([
    { author: 'Lee', idx: 1 },
    { author: 'Lin', idx: 2 },
  ])
  expect(r.archive.readText('ppt/commentAuthors.xml')).toMatch(/name="Lin"[^>]*lastIdx="2"/)
})
it('deleting a group moves member comments to the slide', async () => {
  const o = await deck()
  const slide = o.deck.slides[0]!
  const boxes = [0, 1000].map((x) =>
    addElement(slide, { kind: 'rect', offset: { x, y: 0, cx: 500, cy: 500 } }),
  )
  thread(o, elementSpid(boxes[0]!)!)
  groupElements(
    o,
    0,
    boxes.map((b) => b.id),
  )
  const grouped = o.deck.slides[0]!
  expect(deleteElement(o, grouped, grouped.elements[0]!.id)).toBe(true)
  const xml = commentsOf(await saved(o), 0)
  expect(xml).toContain('<pc:sldMkLst')
  expect(xml).not.toContain('ac:spMk')
  expect(xml).toContain('id="{R}"')
})

it('deleting a pasted slide removes its private link target and layout chain', async () => {
  const source = await deck()
  const second = duplicateSlide(source, 0)!
  appendRelationship(
    source.archive,
    source.deck.slides[0]!.path,
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide',
    second.path.split('/').pop()!,
  )
  const other = await deck()
  const before = new Set(other.archive.entries.keys())
  const pasted = pasteSlide(other, 0, copySlide(source, 0)!)!
  expect(other.archive.has(part(other, pasted.path, 'slide'))).toBe(true)
  deleteSlide(other, 1)
  expect(new Set((await saved(other)).archive.entries.keys())).toEqual(before)
})
