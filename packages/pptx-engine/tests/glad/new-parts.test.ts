// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import {
  addElement,
  addPicture,
  copySlide,
  createBlankPptx,
  deleteSlide,
  duplicateSlide,
  getSections,
  groupElements,
  insertSlideWithLayout,
  listLayouts,
  openPptx,
  pasteSlide,
  savePptx,
  ensurePageMaster,
  setSections,
} from '../../src/glad'
import { ensureBuiltinLayout } from '../../src/builtin-layouts'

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

it('a built-in layout is added to a master that declares the prefix on its layouts only', async () => {
  const { archive, deck } = await openPptx(await createBlankPptx())
  const declared = / xmlns:r="[^"]*"/.exec(archive.readText(MASTER)!)![0]
  const local = archive
    .readText(MASTER)!
    .replace(declared, '')
    .replace(/<p:sldLayoutId /g, `<p:sldLayoutId${declared} `)
  archive.entries.set(MASTER, Buffer.from(local))
  expect(ensureBuiltinLayout(archive, deck.size, 'twoContent')).not.toBeNull()
  expect(/<p:sldMaster [^>]*>/.exec(archive.readText(MASTER)!)![0]).toContain('xmlns:r=')
})

it('a master that differs only in its picture comes along with the slide', async () => {
  const [target, source] = await Promise.all(
    ['one', 'two'].map(async (logo) => {
      const deck = await openPptx(await createBlankPptx())
      const rels = 'ppt/slideMasters/_rels/slideMaster1.xml.rels'
      const image =
        '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo.png"/></Relationships>'
      const linked = deck.archive.readText(rels)!.replace('</Relationships>', image)
      deck.archive.entries.set(rels, Buffer.from(linked))
      deck.archive.entries.set('ppt/media/logo.png', Buffer.concat([PNG, Buffer.from(logo)]))
      return deck
    }),
  )
  const paste = (slide = copySlide(source!, 0)!) =>
    pasteSlide(target!, 0, slide, { keepSourceFormatting: true })
  const masters = () =>
    [...target!.archive.entries.keys()].filter((p) => /slideMasters\/[^/]*\.xml$/.test(p))
  // a browser has no global Buffer
  vi.stubGlobal('Buffer', undefined)
  try {
    paste()
  } finally {
    vi.unstubAllGlobals()
  }
  expect(masters()).toHaveLength(2)
  paste()
  expect(masters()).toHaveLength(2)
})

it('a master that differs only in the address of a linked picture comes along with the slide', async () => {
  const [target, source] = await Promise.all(
    ['one', 'two'].map(async (logo) => {
      const deck = await openPptx(await createBlankPptx())
      const rels = 'ppt/slideMasters/_rels/slideMaster1.xml.rels'
      const image = `<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="https://example.com/?logo=${logo}&amp;size=2" TargetMode="External"/></Relationships>`
      const linked = deck.archive.readText(rels)!.replace('</Relationships>', image)
      deck.archive.entries.set(rels, Buffer.from(linked))
      return deck
    }),
  )
  const masters = () =>
    [...target!.archive.entries.keys()].filter((p) => /slideMasters\/[^/]*\.xml$/.test(p))
  for (let i = 0; i < 2; i++) {
    pasteSlide(target!, 0, copySlide(source!, 0)!, { keepSourceFormatting: true })
    expect(masters()).toHaveLength(2)
  }
})

it('a master that declares the prefix on its layouts only comes once, a save between too', async () => {
  const source = await openPptx(await createBlankPptx())
  const text = source.archive.readText(MASTER)!.replace('<p:cSld', '<p:cSld name="Other"')
  const declared = / xmlns:r="[^"]*"/.exec(text)![0]
  const local = text.replace(declared, '').replace(/<p:sldLayoutId /g, `<p:sldLayoutId${declared} `)
  source.archive.entries.set(MASTER, Buffer.from(local))
  let target = await openPptx(await createBlankPptx())
  for (let i = 0; i < 2; i++) {
    pasteSlide(target, 0, copySlide(source, 0)!, { keepSourceFormatting: true })
    target = await openPptx(await savePptx(target))
    const masters = [...target.archive.entries.keys()].filter((p) =>
      /slideMasters\/[^/]*\.xml$/.test(p),
    )
    expect(masters).toHaveLength(2)
  }
})

it('a presentation that declares the relationship prefix on its entries is saved with it on the root', async () => {
  const PRES = 'ppt/presentation.xml'
  const other = await openPptx(await createBlankPptx())
  const master = other.archive.readText(MASTER)!.replace('<p:cSld', '<p:cSld name="Other"')
  other.archive.entries.set(MASTER, Buffer.from(master))
  const edits: ((deck: Awaited<ReturnType<typeof openPptx>>) => unknown)[] = [
    (deck) => insertSlideWithLayout(deck, 0, listLayouts(deck.archive)[0]!.path),
    (deck) => duplicateSlide(deck, 0),
    (deck) => pasteSlide(deck, 0, copySlide(other, 0)!, { keepSourceFormatting: true }),
    (deck) => ensurePageMaster(deck.archive, 'handout'),
  ]
  for (const edit of edits) {
    const deck = await openPptx(await createBlankPptx())
    const text = deck.archive.readText(PRES)!
    const declared = / xmlns:r="[^"]*"/.exec(text)![0]
    const local = text
      .replace(declared, '')
      .replace(/<p:sld(?:Master)?Id /g, (tag) => tag.trimEnd() + declared + ' ')
    deck.archive.entries.set(PRES, Buffer.from(local))
    expect(edit(deck)).toBeTruthy()
    const saved = await openPptx(await savePptx(deck))
    expect(/<p:presentation [^>]*>/.exec(saved.archive.readText(PRES)!)![0]).toContain(declared)
  }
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

it('slide entries written with an end tag take a new slide in their place, and go with their slide', async () => {
  const PRES = 'ppt/presentation.xml'
  const opened = await openPptx(await createBlankPptx())
  duplicateSlide(opened, 0)
  setSections(opened, [
    { id: '{11111111-2222-3333-4444-555555555555}', name: 'One', slideIndices: [0] },
    { id: '{11111111-2222-3333-4444-666666666666}', name: 'Two', slideIndices: [1] },
  ])
  const long = opened.archive
    .readText(PRES)!
    .replace(/<(p(?:14)?:sldId)( [^>]*)\/>/g, '<$1$2></$1>')
  opened.archive.entries.set(PRES, Buffer.from(long))
  const deck = await openPptx(await savePptx(opened))
  insertSlideWithLayout(deck, 0, listLayouts(deck.archive)[0]!.path)
  const sections = async () =>
    getSections(await openPptx(await savePptx(deck))).map((s) => s.slideIndices)
  expect(await sections()).toEqual([[0, 1], [2]])
  expect(deleteSlide(deck, 0)).toBe(true)
  expect(await sections()).toEqual([[0], [1]])
  expect(deck.archive.readText(PRES)!.match(/<p14:sldId /g)).toHaveLength(2)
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
