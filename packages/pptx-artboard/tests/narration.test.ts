// SPDX-License-Identifier: Apache-2.0
// A recorded talk as PowerPoint's narration, and a deck PowerPoint recorded
// (docs/spec/editors/design-slide-tools.md, Record a talk, PowerPoint).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import type { SlideNarration } from '@gladoffice/artboard/capabilities'
import {
  createDocument,
  createPage,
  createShape,
  type MediaElement,
} from '@gladoffice/artboard/model'
import {
  getSlideAdvanceTime,
  groupElements,
  narrationSpids,
  openPptx,
  savePptx,
} from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto, writeNarration } from '../src/index'

const clip = (n: number) => new Uint8Array(200).fill(n)
const valid = async (bytes: Uint8Array) => {
  if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
}
const box = { x: 0.76, y: 0.74, width: 0.22, height: 0.22 }

function deck() {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Talk' })
  const shape = (order: number, trigger: 'auto' | 'click', delay: number) =>
    createShape({
      x: 100 * order,
      width: 80,
      height: 80,
      animation: { effect: 'fade', trigger, delay, duration: 400, order },
    })
  doc.pages[0]!.elements.push(shape(1, 'auto', 500), shape(2, 'auto', 2000), shape(3, 'click', 0))
  // PowerPoint writes this one in two versions, each with the slide's time
  doc.pages[0]!.transition = { effect: 'morph', duration: 700 }
  doc.pages.push(createPage())
  return doc
}

const talk = (n = 1): SlideNarration[] => [
  {
    slide: 0,
    advance: 9000,
    voice: { bytes: clip(n), duration: 9000 },
    pictures: [
      {
        bytes: clip(n + 1),
        at: 0,
        duration: 1000,
        box,
        crop: { x: 0.21875, y: 0 },
        shape: 'heart',
      },
      { bytes: clip(n + 2), at: 1500, duration: 7000, box, crop: { x: 0, y: 0 }, shape: 'hexagon' },
    ],
    laser: [
      [
        [100, 0.5, 0.5],
        [150, 0.25, 1],
      ],
    ],
  },
  { slide: 1, advance: 3000, voice: { bytes: clip(9), duration: 3000 }, pictures: [], laser: [] },
]

const slideOne = async (bytes: Uint8Array) => (await openPptx(bytes)).deck.slides[0]!
const starts = (doc: { pages: { elements: unknown[] }[] }) =>
  (doc.pages[0]!.elements as MediaElement[]).flatMap(({ type, animation }) =>
    animation?.trigger === 'auto' ? [[type, animation.order, animation.delay]] : [],
  )

describe('a recorded talk in PowerPoint', () => {
  it('each slide has its voice and pictures as narration, and goes on by itself', async () => {
    const bytes = await writeNarration((await exportPptx(deck())).bytes, talk())
    await valid(bytes)
    const opened = await openPptx(bytes)
    const [one, two] = opened.deck.slides
    expect([getSlideAdvanceTime(one!), getSlideAdvanceTime(two!)]).toEqual([9000, 3000])
    expect([narrationSpids(one!).length, narrationSpids(two!).length]).toEqual([1, 1])
    const xml = one!.originalXml
    expect(xml.match(/<p15:isNarration /g)).toHaveLength(3)
    expect(xml.match(/<p:(?:audio|video)\b/g)).toHaveLength(3)
    expect(xml.match(/showWhenStopped="0"/g)).toHaveLength(3)
    // a click that plays a build does not stop the voice
    expect(xml).not.toContain(
      'evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:endCondLst>',
    )
    expect(xml).toContain('<a:srcRect l="21875" t="0" r="21875" b="0"/>')
    expect(xml).toContain('prst="heart"')
    expect(xml.match(/<p:transition\b/g)).toHaveLength(xml.match(/advTm="9000"/g)!.length)
    expect(xml).toContain('<p14:tracePt t="150" x="3048000" y="6858000"/>')
    expect(opened.archive.readText('ppt/presProps.xml')).toContain('showNarration="1"')
  })

  it("the slide's own effects keep their times and their clicks", async () => {
    const file = (await exportPptx(deck())).bytes
    const { doc: before } = await importPptx(file)
    const { doc } = await importPptx(await writeNarration(file, talk()))
    let at = 0
    const times = starts(doc)
      .sort((a, b) => Number(a[1]) - Number(b[1]))
      .map(([type, , delay]) => [type, (at += Number(delay))])
    expect(times).toEqual([
      ['media', 0],
      ['media', 0],
      ['shape', 500],
      ['media', 1500],
      ['shape', 2500],
    ])
    const clicks = (d: typeof doc) =>
      d.pages[0]!.elements.filter((el) => el.animation?.trigger === 'click').length
    expect([clicks(before), clicks(doc)]).toEqual([1, 1])
  })

  it('a recording replaces the narration the slide had', async () => {
    const once = await writeNarration((await exportPptx(deck())).bytes, talk())
    const twice = await writeNarration(once, talk(20))
    await valid(twice)
    const { archive, deck: d } = await openPptx(twice)
    expect(d.slides[0]!.originalXml.match(/<p:cMediaNode /g)).toHaveLength(3)
    expect(d.slides[0]!.originalXml.match(/<p14:laserTraceLst /g)).toHaveLength(1)
    const media = [...archive.entries.keys()].filter((p) => /media\/media\d+\./.test(p))
    expect(media).toHaveLength(4)
  })
})

/** the exported deck with its first slide's XML changed */
async function changed(change: (xml: string) => string, doc = deck()) {
  const files = unzipSync((await exportPptx(doc)).bytes)
  const name = 'ppt/slides/slide1.xml'
  const xml = strFromU8(files[name]!)
  const other = change(xml)
  expect(other).not.toBe(xml)
  return zipSync({ ...files, [name]: strToU8(other) })
}

describe('a slide as PowerPoint writes it', () => {
  const creation =
    '<p:extLst><p:ext uri="{BB962C8B-B14F-4D97-AF65-F5344CB8AC3E}">' +
    '<p14:creationId xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" val="1"/></p:ext></p:extLst>'

  it.each([
    ['an id on its drawing', '</p:cSld>', `${creation}</p:cSld>`],
    ['an empty extension list', '</p:sld>', '<p:extLst/></p:sld>'],
  ])('one without animations and with %s has one timing and one list', async (_, at, put) => {
    const doc = deck()
    for (const el of doc.pages[0]!.elements) delete el.animation
    const bytes = await writeNarration(await changed((xml) => xml.replace(at, put), doc), talk())
    await valid(bytes)
    const xml = (await slideOne(bytes)).originalXml
    expect(xml.match(/<p:timing\b/g)).toHaveLength(1)
    expect(xml.slice(xml.indexOf('</p:cSld>')).match(/<p:extLst\b/g)).toHaveLength(1)
    expect(xml.indexOf('<p:timing')).toBeGreaterThan(xml.indexOf('</p:cSld>'))
  })

  it('a timing in two versions becomes one, with the narration', async () => {
    const bytes = await writeNarration(
      await changed((xml) =>
        xml.replace(
          /<p:timing>.*<\/p:timing>/s,
          (timing) =>
            '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
            '<mc:Choice xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" Requires="p14">' +
            `${timing}</mc:Choice><mc:Fallback>${timing}</mc:Fallback></mc:AlternateContent>`,
        ),
      ),
      talk(),
    )
    await valid(bytes)
    expect((await slideOne(bytes)).originalXml.match(/<p:timing\b/g)).toHaveLength(1)
  })

  it('a narration that was grouped with a shape does not take the shape along', async () => {
    const once = await openPptx(await writeNarration((await exportPptx(deck())).bytes, talk()))
    const slide = once.deck.slides[0]!
    const pics = slide.elements.filter((el) => el.type === 'picture').map((el) => el.id)
    const shape = slide.elements.find((el) => el.type !== 'picture')!
    expect(groupElements(once, 0, [shape.id, pics.at(-1)!])).toBeTruthy()
    const again = await writeNarration(await savePptx(once), talk())
    await valid(again)
    expect((await slideOne(again)).elements.some((el) => el.type === 'group')).toBe(true)
  })
})

/** the timing of a slide PowerPoint recorded: the attributes it writes, in its order */
async function recordedByPowerPoint() {
  const opened = await openPptx(await writeNarration((await exportPptx(deck())).bytes, talk()))
  return savePptx(opened)
}

describe('a deck recorded in PowerPoint', () => {
  it('its narration is a sound that plays with the slide, and stays narration on every save', async () => {
    const bytes = await recordedByPowerPoint()
    const { doc, source, report } = await importPptx(bytes)
    expect(report.items.filter((i) => i.severity === 'lost')).toEqual([])
    expect(doc.recording).toBeUndefined()
    const snapshot = structuredClone(doc)
    const base = { bytes, source, snapshot }
    // an edit of the slide, then one that writes its timing anew
    doc.pages[0]!.elements.find((el) => el.type === 'shape')!.x += 50
    const moved = await savePptxOnto(doc, base)
    const shape = doc.pages[0]!.elements.find((el) => el.animation?.trigger === 'click')!
    shape.animation = { ...shape.animation!, duration: 900 }
    const timed = await savePptxOnto(doc, base)
    for (const saved of [moved, timed]) {
      await valid(saved.bytes)
      const slide = await slideOne(saved.bytes)
      expect(narrationSpids(slide)).toHaveLength(1)
      expect(slide.originalXml.match(/<p:cMediaNode /g)).toHaveLength(3)
      expect(slide.originalXml.match(/<p15:isNarration /g)).toHaveLength(3)
      expect(slide.originalXml.match(/<p14:laserTraceLst /g)).toHaveLength(1)
      expect(getSlideAdvanceTime(slide)).toBe(9000)
    }
  })
})
