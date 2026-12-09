// SPDX-License-Identifier: Apache-2.0
// One parse of a deck's layout and master per read (docs/spec/editors/presentation.md,
// Opening PowerPoint files).
import { XMLParser } from 'fast-xml-parser'
import { afterEach, expect, it, vi } from 'vitest'
import { createBlankPptx, duplicateSlide, openPptx, savePptx } from '../src/index'
import { parseShared, withParseMemo } from '../src/parse-memo'

afterEach(() => vi.restoreAllMocks())

it("a deck's layout and master are parsed once, not once per slide", async () => {
  const opened = await openPptx(await createBlankPptx())
  for (let i = 0; i < 4; i++) duplicateSlide(opened, 0)
  const bytes = await savePptx(opened)
  const master = opened.archive.readText('ppt/slideMasters/slideMaster1.xml')!
  const parse = vi.spyOn(XMLParser.prototype, 'parse')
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
  const original = XMLParser.prototype.parse
  const freeze = (value: unknown): unknown => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value)
      Object.values(value).forEach(freeze)
    }
    return value
  }
  vi.spyOn(XMLParser.prototype, 'parse').mockImplementation(function (
    this: XMLParser,
    ...args: Parameters<XMLParser['parse']>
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
      parseShared(parser, xml)
      parseShared(parser, xml)
      throw new Error('broken part')
    }),
  ).rejects.toThrow('broken part')
  expect(parseShared(parser, xml)).not.toBe(parseShared(parser, xml))
})

it('the memo keeps no tree after the read ends', async () => {
  const parser = new XMLParser()
  const xml = '<a><b>1</b></a>'
  expect(parseShared(parser, xml)).not.toBe(parseShared(parser, xml))
  let kept: unknown
  await withParseMemo(async () => {
    parseShared(parser, xml)
    kept = parseShared(parser, xml)
    expect(parseShared(parser, xml)).toBe(kept)
  })
  expect(parseShared(parser, xml)).not.toBe(kept)
})
