// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import {
  addElement,
  addPicture,
  copySlide,
  createBlankPptx,
  duplicateSlide,
  getSections,
  groupElements,
  insertSlideWithLayout,
  listLayouts,
  openPptx,
  pasteSlide,
  savePptx,
  setSections,
} from '../../src/glad'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
const MASTER = 'ppt/slideMasters/slideMaster1.xml'
const box = { x: 0, y: 0, cx: 900000, cy: 900000 }

it('a picture on a slide that declares no relationship prefix is written with one', async () => {
  const opened = await openPptx(await createBlankPptx())
  const path = opened.deck.slides[0]!.path
  const bare = opened.archive.readText(path)!.replace(/ xmlns:r="[^"]*"/, '')
  opened.archive.entries.set(path, Buffer.from(bare))
  const deck = await openPptx(await savePptx(opened))
  expect(deck.archive.readText(path)).not.toContain('xmlns:r=')
  addPicture(deck, deck.deck.slides[0]!, { bytes: PNG, ext: 'png', offset: box })
  const saved = (await openPptx(await savePptx(deck))).archive.readText(path)!
  expect(saved).toContain('r:embed=')
  expect(/<p:sld [^>]*>/.exec(saved)![0]).toContain('xmlns:r=')
})

it('a master that comes with a slide shares no number with those of the deck, and comes once', async () => {
  const target = await openPptx(await createBlankPptx())
  const source = await openPptx(await createBlankPptx())
  const other = source.archive.readText(MASTER)!.replace('<p:cSld', '<p:cSld name="Other"')
  source.archive.entries.set(MASTER, Buffer.from(other))
  const paste = () => pasteSlide(target, 0, copySlide(source, 0)!, { keepSourceFormatting: true })
  paste()
  paste()
  const { archive } = await openPptx(await savePptx(target))
  const masters = [...archive.entries.keys()].filter((p) => /slideMasters\/[^/]*\.xml$/.test(p))
  expect(masters).toHaveLength(2)
  const numbers = ['ppt/presentation.xml', ...masters].flatMap((p) =>
    [...archive.readText(p)!.matchAll(/<p:sld(?:Master|Layout)Id [^>]*?\bid="(\d+)"/g)].map(
      (m) => m[1],
    ),
  )
  expect(numbers.length).toBeGreaterThanOrEqual(4)
  expect(new Set(numbers).size).toBe(numbers.length)
})

it('a slide added with a layout is in the section of the slide before it', async () => {
  const opened = await openPptx(await createBlankPptx())
  setSections(opened, [
    { id: '{11111111-2222-3333-4444-555555555555}', name: 'One', slideIndices: [0] },
  ])
  insertSlideWithLayout(opened, 0, listLayouts(opened.archive)[0]!.path)
  const saved = await openPptx(await savePptx(opened))
  expect(getSections(saved)[0]!.slideIndices).toEqual([0, 1])
  expect(saved.archive.readText('ppt/presentation.xml')!.match(/<p14:sldId /g)).toHaveLength(2)
})

it('a duplicate without its text has none in its groups either', async () => {
  const opened = await openPptx(await createBlankPptx())
  const slide = opened.deck.slides[0]!
  const ids = ['first', 'second'].map(
    (text) =>
      addElement(slide, { kind: 'textbox', offset: box, paragraphs: [{ runs: [{ text }] }] }).id,
  )
  groupElements(opened, 0, ids)
  const path = duplicateSlide(opened, 0, { clearText: true })!.path
  const saved = await openPptx(await savePptx(opened))
  expect(saved.archive.readText(path)).toContain('<p:grpSp>')
  expect(saved.archive.readText(path)).not.toMatch(/first|second/)
})
