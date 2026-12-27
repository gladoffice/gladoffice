// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import {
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
it('deleting a copied comment leaves the original', async () => {
  const o = await deck()
  const comment = addSlideComment(o, 0, { author: 'Lin', text: 'Keep me' })!
  duplicateSlide(o, 0)
  expect(deleteSlideComment(o, 1, comment)).toBe(true)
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
