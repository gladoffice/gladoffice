// SPDX-License-Identifier: Apache-2.0
// Effects the file plays by letter or by word, set so in PowerPoint (docs/spec/pptx-mapping.md,
// Animation presets, Letters as the file sets them).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { beforeAll, expect, it } from 'vitest'
import { loadPresetPlayer, playsPreset } from '@gladoffice/artboard/animation/preset-player'
import { sampleTimeline } from '@gladoffice/artboard/animation/sample'
import { registerArtboardCapabilities } from '@gladoffice/artboard/capabilities'
import {
  buildTimeline,
  createDocument,
  createShape,
  createText,
  pageContext,
  type ArtboardDocument,
  type CanvasElement,
} from '@gladoffice/artboard/model'
import {
  elementSpid,
  openPptx,
  savePptx,
  setSlideAnimations,
  type SlideAnimation,
} from '@gladoffice/pptx-engine'
import { exportPptx, importPptx, savePptxOnto } from '../src/index'

const SLIDE = 'ppt/slides/slide1.xml'
const text = (words = 'Hey you') => createText({ text: words, x: 96, y: 108, width: 400 })
const shaped = () =>
  ({
    ...createShape({ x: 96, y: 108, width: 400, height: 108 }),
    type: 'group',
    children: [
      createShape({ shapeId: 'rect', x: 0, y: 0, width: 400, height: 108 }),
      { ...text(), x: 0, y: 0 },
    ],
  }) as unknown as CanvasElement

/** a slide of `el` with `effect`, its text animated as `iterate` says, and a shape with a Zoom */
async function open(
  effect: SlideAnimation['effect'],
  iterate: string,
  el: CanvasElement = text(),
  over: Partial<SlideAnimation> = {},
) {
  const made = createDocument({ width: 960, height: 540 })
  made.pages[0]!.elements = [el, createShape({ x: 600, y: 300, width: 90, height: 90 })]
  const opened = await openPptx((await exportPptx(made)).bytes)
  const slide = opened.deck.slides[0]!
  const [one, two] = slide.elements.map((e) => elementSpid(e)!)
  const step = { trigger: 'onClick' as const, durationMs: 500, delayMs: 0 }
  setSlideAnimations(slide, [
    { ...step, spid: one!, effect, ...over },
    { ...step, spid: two!, effect: 'zoom' },
  ])
  const zip = unzipSync(await savePptx(opened))
  zip[SLIDE] = strToU8(
    strFromU8(zip[SLIDE]!).replace(
      /(presetID=[^>]*><p:stCondLst>.*?<\/p:stCondLst>)(?:<p:iterate.*?<\/p:iterate>)?/,
      `$1<p:iterate ${iterate}</p:iterate>`,
    ),
  )
  const bytes = zipSync(zip)
  const { doc, source } = await importPptx(bytes)
  return { doc, base: { bytes, source, snapshot: structuredClone(doc) } }
}

const timelineOf = (doc: ArtboardDocument) =>
  buildTimeline(doc.pages[0]!, pageContext(doc, doc.pages[0]!))
const seen = (doc: ArtboardDocument, ms: number) =>
  [...sampleTimeline(timelineOf(doc), ms, { clicks: [0] }).values()]
    .find((s) => s.segments)!
    .segments!.map((l) => (l.opacity ?? 1) > 0)
/** the first effect's letters and behaviors; a slide written again counts its nodes anew */
const par = (bytes: Uint8Array) =>
  /<p:iterate[\s\S]*?<\/p:childTnLst>/
    .exec(strFromU8(unzipSync(bytes)[SLIDE]!))![0]
    .replace(/(<p:cTn id=")\d+/g, '$1')

beforeAll(async () => {
  registerArtboardCapabilities({ pptxPlayer: () => import('../src/preset-player') })
  await loadPresetPlayer((await open('fade', 'type="lt"><p:tmAbs val="50"/>')).doc.pages)
})

it('an effect of ours set to play by letter does, and keeps its XML in a slide written again', async () => {
  for (const el of [text(), shaped()]) {
    const { doc, base } = await open('fade', 'type="lt"><p:tmPct val="10000"/>', el)
    const step = timelineOf(doc).clicks[0]!.find((s) => s.seg)!
    expect([step.duration, step.seg!.n, step.seg!.st]).toEqual([500 + 5 * 50, 6, 50])
    expect(seen(doc, 125)).toEqual([true, true, true, false, false, false])
    // as the file format has it (glad-schema-values.ts)
    const { pptxPreset } = doc.pages[0]!.elements[0]!.animation!
    expect(pptxPreset).toMatch(/^#[\da-z]+-[\da-z]+$/)
    doc.pages[0]!.elements[1]!.animation!.duration = 900
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    expect(par(saved.bytes)).toBe(par(base.bytes))
  }
})

it('Appear by letter types the text', async () => {
  const { doc } = await open('appear', 'type="lt"><p:tmAbs val="80"/>')
  expect(seen(doc, 170)).toEqual([true, true, true, false, false, false])
})

it('a preset waits between its letters, or its words, as the file says', async () => {
  const slow = await open('drop', 'type="lt"><p:tmAbs val="40"/>')
  expect(timelineOf(slow.doc).clicks[0]![0]!.seg).toMatchObject({ by: 'grapheme', n: 6, st: 40 })
  const words = await open('drop', 'type="wd"><p:tmAbs val="300"/>')
  expect(timelineOf(words.doc).clicks[0]![0]!.seg).toMatchObject({ by: 'word', n: 2, st: 300 })
  expect(seen(words.doc, 200)).toEqual([true, false])
})

it('a share of the duration between letters is not rounded', async () => {
  const pct = 'type="lt"><p:tmPct val="5000"/>'
  const { doc } = await open('fade', pct, text(), { durationMs: 750 })
  expect(timelineOf(doc).clicks[0]![0]).toMatchObject({ duration: 937.5, seg: { st: 37.5 } })
})

it('a shape and its text are wiped from the side the file says', async () => {
  const word = 'type="wd"><p:tmAbs val="100"/>'
  const from = async (direction: 'top' | 'left') => {
    const { doc } = await open('wipe', word, shaped(), { direction })
    const own = doc.pages[0]!.elements[0]!
    const [body, label] = own.type === 'group' ? own.children : []
    const now = sampleTimeline(timelineOf(doc), 200, { clicks: [0] })
    return [now.get(body!.id)!.inset, now.get(label!.id)!.segments![0]!.inset]
  }
  const [top, left] = [await from('top'), await from('left')]
  for (const k of [0, 1]) {
    // what is still covered: the bottom, and the right
    expect(top[k]![2]).toBeGreaterThan(0)
    expect(top[k]![1]).toBe(0)
    expect(left[k]![1]).toBeGreaterThan(0)
    expect(left[k]![2]).toBe(0)
  }
})

it('what the page cannot play by letters plays whole: a path, letters from the last, a shape', async () => {
  const from = (iterate: string) => open('fade', iterate)
  const last = (await from('type="lt" backwards="1"><p:tmAbs val="50"/>')).doc
  const path = (
    await open('motionPath', 'type="lt"><p:tmAbs val="50"/>', text(), {
      motionPath: 'M 0 0 L 0.25 0',
    })
  ).doc
  const bare = (await open('fade', 'type="lt"><p:tmAbs val="50"/>', createShape({ width: 90 }))).doc
  for (const doc of [last, path, bare]) {
    const [step] = timelineOf(doc).clicks[0]!
    expect([step!.seg, step!.duration]).toEqual([undefined, 500])
    expect(step!.kf!.length).toBeGreaterThan(1)
  }
  expect(playsPreset({ effect: 'fade', pptxPreset: '#1z141z3-9' })).toBe(false)
})
