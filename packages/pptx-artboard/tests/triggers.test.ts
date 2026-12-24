// SPDX-License-Identifier: Apache-2.0
// Effects a click on an object starts, to and from PowerPoint (docs/spec/pptx-mapping.md,
// Animations, Triggers).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import {
  createDocument,
  createShape,
  createText,
  effectsOf,
  type CanvasElement,
  type ArtboardDocument,
  type ElementAnimation,
  type GroupElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

const PART = 'ppt/slides/slide1.xml'
const slide = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)[PART]!)
const sequences = (xml: string) =>
  [
    ...xml.matchAll(/<p:seq\b(?:(?!<\/p:seq>)[\s\S])*nodeType="interactiveSeq"[\s\S]*?<\/p:seq>/g),
  ].map(([s]) => s)
const valid = async (bytes: Uint8Array) => {
  if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
}
const click = (order: number, over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 500,
  delay: 0,
  trigger: 'click',
  order,
  ...over,
})

/** two questions, each with an answer; the first is hidden again by a second click */
function quiz(): ArtboardDocument {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Quiz' })
  doc.kind = 'deck'
  const text = (id: string, y: number, over: Partial<TextElement> = {}) =>
    createText({ id, text: id, x: 100, y, width: 600, height: 100, ...over })
  doc.pages[0]!.elements = [
    text('q1', 100),
    text('q2', 300),
    text('title', 500, { animation: click(1) }),
    text('a1', 700, {
      animation: click(2, { effect: 'zoom', clickOn: 'q1', sound: 'pop' }),
      animations: [click(4, { effect: 'fade-out', clickOn: 'q1' })],
    }),
    text('a2', 900, {
      text: 'a2\ntwo',
      animation: click(3, { byParagraph: true, clickOn: 'q2' }),
    }),
  ]
  return doc
}
/** a text box by its first line */
const nameOf = (el?: CanvasElement) => (el as TextElement | undefined)?.text.split('\n')[0]
/** the page's effects by element name, each with the name of the element that starts it */
const played = (doc: ArtboardDocument) => {
  const els = doc.pages[0]!.elements
  const name = (id?: string) => nameOf(els.find((e) => e.id === id))
  return Object.fromEntries(
    els.flatMap((el) =>
      effectsOf(el).length
        ? [[nameOf(el), effectsOf(el).map((a) => [a.effect, a.trigger, name(a.clickOn)])]]
        : [],
    ),
  )
}
const PLAYED = {
  title: [['fade', 'click', undefined]],
  a1: [
    ['zoom', 'click', 'q1'],
    ['fade-out', 'click', 'q1'],
  ],
  a2: [['fade', 'click', 'q2']],
}
/** the exported quiz opened again, its slide's XML changed by `edit` */
async function opened(edit: (xml: string) => string = (xml) => xml) {
  const zip = unzipSync((await exportPptx(quiz())).bytes)
  const bytes = zipSync({ ...zip, [PART]: strToU8(edit(strFromU8(zip[PART]!))) })
  await valid(bytes)
  const { doc, source, report } = await importPptx(bytes)
  const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
  const el = (name: string) => doc.pages[0]!.elements.find((e) => nameOf(e) === name) as TextElement
  return { bytes, doc, base, report, el }
}
/** the first question's two effects wait for a double click */
const onDoubleClick = (xml: string) =>
  xml.replace(/(nodeType="interactiveSeq"><p:stCondLst><p:cond evt=")onClick/, '$1onDblClick')
/** the timing as PowerPoint writes it for a bounce end, and again for older versions */
const inTwoVersions = (xml: string) =>
  xml.replace(
    /<p:timing>[\s\S]*<\/p:timing>/,
    (timing) =>
      '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
      '<mc:Choice xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" Requires="p14">' +
      `${timing}</mc:Choice><mc:Fallback>${timing}</mc:Fallback></mc:AlternateContent>`,
  )
const lost = (report: { items: { code: string; count: number }[] }) =>
  report.items.filter((i) => i.code === 'animation.trigger').map((i) => i.count)

describe('effects started by a click on an object in PowerPoint', () => {
  it('an exported deck has a sequence for each object, with its sounds, paragraphs and builds', async () => {
    const { bytes, notice } = await exportPptx(quiz())
    await valid(bytes)
    expect(notice).toEqual([])
    const xml = slide(bytes)
    const [q1, q2] = sequences(xml)
    expect(sequences(xml)).toHaveLength(2)
    const spids = [...xml.matchAll(/<p:cNvPr id="(\d+)" name="TextBox/g)].map((m) => m[1]!)
    const spid = (name: string) => spids[['q1', 'q2', 'title', 'a1', 'a2'].indexOf(name)]
    for (const [seq, on] of [
      [q1!, 'q1'],
      [q2!, 'q2'],
    ] as const) {
      expect(seq).toContain('evtFilter="cancelBubble"')
      // it starts, and goes on, by a click on its object
      expect(
        seq.match(
          new RegExp(`<p:cond evt="onClick" delay="0"><p:tgtEl><p:spTgt spid="${spid(on)}"/>`, 'g'),
        ),
      ).toHaveLength(2)
      // two clicks: the first group plays with the one that starts the sequence
      expect(seq.match(/nodeType="clickEffect"/g)).toHaveLength(2)
      expect(
        seq.match(
          /<p:childTnLst><p:par><p:cTn id="\d+" fill="hold"><p:stCondLst><p:cond delay="0"/,
        ),
      ).toBeTruthy()
    }
    expect(q1).toContain('<p:sndTgt')
    expect(q2!.match(/<p:pRg st="\d" end="\d"\/>/g)!.length).toBeGreaterThan(1)
    const main = xml.slice(xml.indexOf('nodeType="mainSeq"'), xml.indexOf('interactiveSeq'))
    expect(main.match(/nodeType="clickEffect"/g)).toHaveLength(1)
    const ids = [...xml.matchAll(/<p:cTn id="(\d+)"/g)].map((m) => m[1])
    expect(new Set(ids).size).toBe(ids.length)
    expect(xml).toContain(`<p:bldP spid="${spid('a2')}" grpId="0" uiExpand="1" build="p"/>`)
  })

  it('effects started by a click on an object import with it', async () => {
    const { doc, report, el } = await opened()
    expect(played(doc)).toEqual(PLAYED)
    expect(lost(report)).toEqual([])
    expect(el('a1').animation!.sound).toBe('pop')
    expect(el('a2').animation!.byParagraph).toBe(true)
  })

  it('a save writes the sequences again when a shape in them is written again, and keeps their bytes otherwise', async () => {
    const { bytes, doc, base, el } = await opened()
    el('title').x += 40
    const moved = await savePptxOnto(doc, base)
    expect(sequences(slide(moved.bytes))).toEqual(sequences(slide(bytes)))
    // the object and the shape it shows get new ids
    el('q1').color = '#123456'
    el('a2').color = '#123456'
    const saved = await savePptxOnto(doc, base)
    await valid(saved.bytes)
    expect(saved.notice).toEqual([])
    expect(sequences(slide(saved.bytes))).toHaveLength(2)
    expect(played((await importPptx(saved.bytes)).doc)).toEqual(PLAYED)
    // and once more onto what was saved, with another object for one effect
    const next = { bytes: saved.bytes, source: saved.source, snapshot: structuredClone(doc) }
    el('a1').animation!.clickOn = el('q2').id
    const again = await savePptxOnto(doc, next)
    await valid(again.bytes)
    expect(played((await importPptx(again.bytes)).doc)).toEqual({
      ...PLAYED,
      a1: [['zoom', 'click', 'q2'], PLAYED.a1[1]],
    })
  })

  it('the last effect taken off leaves no empty timing', async () => {
    const { doc, base, el } = await opened()
    for (const name of ['title', 'a2']) delete el(name).animation
    const one = await savePptxOnto(doc, base)
    await valid(one.bytes)
    // no main sequence is left, only the first question's
    expect(slide(one.bytes)).not.toContain('mainSeq')
    expect(sequences(slide(one.bytes))).toHaveLength(1)
    delete el('a1').animation
    delete el('a1').animations
    const none = await savePptxOnto(doc, base)
    await valid(none.bytes)
    expect(slide(none.bytes)).not.toContain('<p:timing')
  })

  it('a deleted object leaves its effects plain click steps', async () => {
    const { doc, base, el } = await opened()
    const id = el('q1').id
    doc.pages[0]!.elements = doc.pages[0]!.elements.filter((e) => e.id !== id)
    const saved = await savePptxOnto(doc, base)
    await valid(saved.bytes)
    expect(sequences(slide(saved.bytes))).toHaveLength(1)
    expect(played((await importPptx(saved.bytes)).doc)).toEqual({
      ...PLAYED,
      a1: PLAYED.a1.map(([effect, trigger]) => [effect, trigger, undefined]),
    })
  })

  it('a sequence that something else than a click starts is listed as lost and kept', async () => {
    const { doc, base, report, el } = await opened(onDoubleClick)
    expect(lost(report)).toEqual([2])
    expect(played(doc)).toEqual({ title: PLAYED.title, a2: PLAYED.a2 })
    el('a2').color = '#123456'
    const saved = await savePptxOnto(doc, base)
    await valid(saved.bytes)
    expect(sequences(slide(saved.bytes))).toHaveLength(2)
    expect(slide(saved.bytes)).toContain('evt="onDblClick"')
  })

  it('a kept sequence follows a shape that is written again', async () => {
    const { doc, base, el } = await opened(onDoubleClick)
    // the object that starts it, and the shape it shows
    for (const name of ['q1', 'a1']) el(name).color = '#123456'
    const saved = await savePptxOnto(doc, base)
    await valid(saved.bytes)
    expect(saved.notice).toEqual([])
    const [kept] = sequences(slide(saved.bytes)).filter((s) => s.includes('onDblClick'))
    const now = (name: string) => saved.source.pages[doc.pages[0]!.id]!.elements[el(name).id]
    expect(new Set([...kept!.matchAll(/spid="(\d+)"/g)].map((m) => Number(m[1])))).toEqual(
      new Set([now('q1'), now('a1')].flat()),
    )
  })

  it('a kept sequence follows a shape in a group that is written again', async () => {
    // the two questions in one group, whose child space is the slide's
    const { doc, base } = await opened((xml) =>
      onDoubleClick(xml).replace(
        /<p:sp>(?:(?!<\/p:sp>)[\s\S])*<\/p:sp><p:sp>(?:(?!<\/p:sp>)[\s\S])*<\/p:sp>/,
        (questions) => {
          const at = '<a:off x="0" y="0"/><a:ext cx="9525000" cy="9525000"/>'
          return (
            '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="90" name="Group"/><p:cNvGrpSpPr/><p:nvPr/>' +
            `</p:nvGrpSpPr><p:grpSpPr><a:xfrm>${at}${at.replace('a:off', 'a:chOff').replace('a:ext', 'a:chExt')}` +
            `</a:xfrm></p:grpSpPr>${questions}</p:grpSp>`
          )
        },
      ),
    )
    const group = doc.pages[0]!.elements.find((e) => e.type === 'group') as GroupElement
    ;(group.children[0] as TextElement).color = '#123456'
    const saved = await savePptxOnto(doc, base)
    await valid(saved.bytes)
    const xml = slide(saved.bytes)
    // the group stays, with a new shape in it
    expect(xml).toContain('<p:cNvPr id="90"')
    expect(xml).toContain('123456')
    const [kept] = sequences(xml).filter((s) => s.includes('onDblClick'))
    const spid = /evt="onDblClick"[^>]*><p:tgtEl><p:spTgt spid="(\d+)"/.exec(kept!)![1]
    expect(xml).toContain(`<p:cNvPr id="${spid}"`)
  })

  it('a repeated effect is listed as lost and kept with its repeat', async () => {
    const { doc, base, report, el } = await opened((xml) =>
      xml.replace(
        /(interactiveSeq"[\s\S]*?<p:cTn\b[^>]*?)( presetID=)/,
        '$1 repeatCount="indefinite"$2',
      ),
    )
    expect(lost(report)).toEqual([2])
    expect(played(doc)).toEqual({ title: PLAYED.title, a2: PLAYED.a2 })
    el('a2').color = '#123456'
    const saved = await savePptxOnto(doc, base)
    await valid(saved.bytes)
    expect(saved.notice).toEqual([])
    expect(slide(saved.bytes)).toContain('repeatCount="indefinite"')
  })

  it('a timing PowerPoint 2010 wrote in two versions is read and written once', async () => {
    const { doc, base, el } = await opened(inTwoVersions)
    expect(played(doc)).toEqual(PLAYED)
    el('a2').color = '#123456'
    const saved = await savePptxOnto(doc, base)
    await valid(saved.bytes)
    expect(played((await importPptx(saved.bytes)).doc)).toEqual(PLAYED)
    expect(sequences(slide(saved.bytes))).toHaveLength(2)
    for (const name of ['title', 'a1', 'a2']) {
      delete el(name).animation
      delete el(name).animations
    }
    const none = await savePptxOnto(doc, base)
    await valid(none.bytes)
    expect(slide(none.bytes)).not.toContain('<p:timing')
  })

  it('both versions stay while a kept effect needs the newer PowerPoint', async () => {
    // a bounce end, in the first version only
    const { doc, base, el } = await opened((xml) =>
      inTwoVersions(onDoubleClick(xml)).replace(
        /(evt="onDblClick"[\s\S]*?<p:cTn\b[^>]*?)( presetID=)/,
        '$1 p14:presetBounceEnd="40000"$2',
      ),
    )
    expect(played(doc)).toEqual({ title: PLAYED.title, a2: PLAYED.a2 })
    el('a2').color = '#123456'
    const saved = await savePptxOnto(doc, base)
    await valid(saved.bytes)
    const [newer, older] = slide(saved.bytes).split('<mc:Fallback>')
    expect(newer).toMatch(/<mc:Choice[^>]*Requires="p14"><p:timing>[\s\S]*p14:presetBounceEnd/)
    expect(older).toContain('<p:timing>')
    expect(played((await importPptx(saved.bytes)).doc)).toEqual(played(doc))
  })

  it('a first effect of the slide itself goes beside the sequence of an object', async () => {
    const path = '../../../fixtures/slides/09-transitions-animations.pptx'
    const bytes = new Uint8Array(readFileSync(resolve(import.meta.dirname, path)))
    const { doc, source } = await importPptx(bytes)
    const base = { bytes, source, snapshot: structuredClone(doc) }
    const page = doc.pages[4]!
    const answer = page.elements.find((e) => effectsOf(e).length)!
    const starts = effectsOf(answer).map((a) => a.clickOn)
    expect(starts).toEqual([starts[0], starts[0]])
    answer.animations = [...answer.animations!, click(9, { effect: 'pulse' })]
    const saved = await savePptxOnto(doc, base)
    await valid(saved.bytes)
    const xml = strFromU8(unzipSync(saved.bytes)['ppt/slides/slide5.xml']!)
    expect(sequences(xml)).toHaveLength(1)
    expect(xml).toContain('nodeType="mainSeq"')
    const again = (await importPptx(saved.bytes)).doc.pages[4]!.elements
    const effects = again.flatMap(effectsOf)
    expect(effects.map((a) => a.clickOn !== undefined).sort()).toEqual([false, true, true])
  })

  it('an object written as several shapes is clicked on its first', async () => {
    const doc = quiz()
    const els = doc.pages[0]!.elements
    els[0] = {
      ...createShape({ id: 'q1', x: 100, y: 100, width: 300, height: 100 }),
      type: 'group',
      opacity: 0.5,
      children: [0, 1].map((i) =>
        createShape({ id: `k${i}`, x: 150 * i, width: 100, height: 100 }),
      ),
    } as (typeof els)[number]
    const { bytes } = await exportPptx(doc)
    await valid(bytes)
    expect(sequences(slide(bytes))).toHaveLength(2)
  })
})
