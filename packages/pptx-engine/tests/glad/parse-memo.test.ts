// SPDX-License-Identifier: Apache-2.0
// One parse of a deck's layout and master per read (docs/spec/editors/presentation.md,
// Opening PowerPoint files).
import { XMLParser as FastXmlParser } from 'fast-xml-parser'
import { afterEach, expect, it, vi } from 'vitest'
import {
  copySlide,
  pasteSlide,
  PackageArchive,
  createBlankPptx,
  duplicateSlide,
  openPptx,
  savePptx,
} from '../../src/glad'
import { withParseMemo, XMLParser } from '../../src/glad/parse-memo'

afterEach(() => vi.restoreAllMocks())

it("a deck's layout and master are parsed once, not once per slide", async () => {
  const opened = await openPptx(await createBlankPptx())
  for (let i = 0; i < 4; i++) duplicateSlide(opened, 0)
  const bytes = await savePptx(opened)
  const master = opened.archive.readText('ppt/slideMasters/slideMaster1.xml')!
  const parse = vi.spyOn(FastXmlParser.prototype, 'parse')
  const reopened = await openPptx(bytes)
  expect(reopened.deck.slides).toHaveLength(5)
  // placeholders and text styles read the master with one parser: a first parse, a second
  // that is kept, then the kept tree for the other slides
  expect(parse.mock.calls.filter(([xml]) => xml === master)).toHaveLength(2)
})

it('a shared tree is only read: opening a deck with every parse deep-frozen changes nothing', async () => {
  const opened = await openPptx(await createBlankPptx())
  for (let i = 0; i < 2; i++) duplicateSlide(opened, 0)
  const bytes = await savePptx(opened)
  const plain = JSON.stringify((await openPptx(bytes)).deck.slides)
  const original = FastXmlParser.prototype.parse
  const freeze = (value: unknown): unknown => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value)
      Object.values(value).forEach(freeze)
    }
    return value
  }
  vi.spyOn(FastXmlParser.prototype, 'parse').mockImplementation(function (
    this: FastXmlParser,
    ...args: Parameters<FastXmlParser['parse']>
  ) {
    return freeze(original.apply(this, args))
  })
  expect(JSON.stringify((await openPptx(bytes)).deck.slides)).toBe(plain)
})

it('a read that throws still ends its memo', async () => {
  const parser = new XMLParser()
  const xml = '<a><b>1</b></a>'
  await expect(
    withParseMemo(async () => {
      parser.parse(xml)
      parser.parse(xml)
      throw new Error('broken part')
    }),
  ).rejects.toThrow('broken part')
  expect(parser.parse(xml)).not.toBe(parser.parse(xml))
})

it('the memo keeps no tree after the read ends', async () => {
  const parser = new XMLParser()
  const xml = '<a><b>1</b></a>'
  expect(parser.parse(xml)).not.toBe(parser.parse(xml))
  let kept: unknown
  await withParseMemo(async () => {
    parser.parse(xml)
    kept = parser.parse(xml)
    expect(parser.parse(xml)).toBe(kept)
  })
  expect(parser.parse(xml)).not.toBe(kept)
})

it('opening a deck reads slide order once', async () => {
  const opened = await openPptx(await createBlankPptx())
  for (let i = 0; i < 5; i++) duplicateSlide(opened, 0)
  const bytes = await savePptx(opened)
  const read = vi.spyOn(PackageArchive.prototype, 'readPresentation')
  const { deck } = await openPptx(bytes)
  expect(deck.slides.map((s) => s.path)).toEqual(opened.deck.slides.map((s) => s.path))
  expect(read).toHaveBeenCalledTimes(1)
})

it('copying slides reuses the deck size and order without parsing changing slide lists', async () => {
  const opened = await openPptx(await createBlankPptx())
  const read = vi.spyOn(opened.archive, 'readPresentation')
  const parse = vi.spyOn(XMLParser.prototype, 'parse')
  await withParseMemo(async () => {
    const bundle = copySlide(opened, 0)!
    expect(bundle.slideSize).toEqual(opened.deck.size)
    const copy = duplicateSlide(opened, 0)!
    const pasted = pasteSlide(opened, 0, bundle)!
    expect(opened.deck.slides.slice(1)).toEqual([pasted, copy])
  })
  expect.soft(read).not.toHaveBeenCalled()
  expect(parse.mock.calls.filter(([xml]) => String(xml).includes('<p:sldIdLst'))).toHaveLength(0)
})
