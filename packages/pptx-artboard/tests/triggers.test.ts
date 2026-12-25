// SPDX-License-Identifier: Apache-2.0
// Effects a click on an object starts, to and from PowerPoint (docs/spec/pptx-mapping.md,
// Animations, Triggers).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { delimiter, resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import {
  createDocument,
  createShape,
  createText,
  effectsOf,
  uid,
  type CanvasElement,
  type ArtboardDocument,
  type ElementAnimation,
  type GroupElement,
  type Page,
  type TextElement,
} from '@gladoffice/artboard/model'
import { groupElements, ungroupElements } from '@gladoffice/artboard/utils/arrange'
import { cloneElement } from '@gladoffice/artboard/utils/factory'
import { clonePageMappingIds } from '@gladoffice/artboard/utils/resize'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto, type PptxBase, type PptxSource } from '../src/index'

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
/** the first effect that a click on an object starts repeats */
const repeated = (xml: string) =>
  xml.replace(
    /(interactiveSeq"(?:(?!<\/p:seq>)[\s\S])*?<p:cTn\b[^>]*?)( presetID=)/,
    '$1 repeatCount="indefinite"$2',
  )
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
    // so do the object and the shape it shows, recoloured: they stay the same shapes
    el('q1').color = '#123456'
    el('a2').color = '#123456'
    const recoloured = await savePptxOnto(doc, base)
    expect(sequences(slide(recoloured.bytes))).toEqual(sequences(slide(bytes)))
    el('a2').animation!.duration = 1250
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
    const { doc, base, report, el } = await opened(repeated)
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
    expect(sequences(slide((await savePptxOnto(doc, base)).bytes))).toHaveLength(4)
    el('a2').animation!.duration = 1250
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

  it('a group put in a group is still the object to click on, over two saves', async () => {
    const { doc, base, el } = await opened()
    const page = doc.pages[0]!
    const [q1, q2, title] = ['q1', 'q2', 'title'].map((name) => el(name).id)
    el('a1').animation!.clickOn = 'inner'
    const other = el('a2')
    groupElements(page, [q2!, title!], 'inner')
    groupElements(page, [q1!, 'inner'], 'outer')
    let last = base
    for (const color of ['#111111', '#222222']) {
      other.color = color
      const saved = await savePptxOnto(doc, last)
      await valid(saved.bytes)
      // on its first shape
      expect(played((await importPptx(saved.bytes)).doc).a1![0]).toEqual(['zoom', 'click', 'q2'])
      last = { bytes: saved.bytes, source: saved.source, snapshot: structuredClone(doc) }
    }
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

it('a fresh export makes a group in a group the object to click on, by its first shape', async () => {
  const doc = quiz()
  const page = doc.pages[0]!
  groupElements(page, ['q1', 'title'], 'inner')
  groupElements(page, ['inner', 'q2'], 'outer')
  for (const a of effectsOf(page.elements.find((e) => e.id === 'a1')!)) a.clickOn = 'inner'
  const { bytes, notice } = await exportPptx(doc)
  await valid(bytes)
  expect(notice).toEqual([])
  expect(sequences(slide(bytes))).toHaveLength(2)
  const { doc: again } = await importPptx(bytes)
  expect(played(again).a1).toEqual(PLAYED.a1)
})

/** what a save says when effects of a kept sequence are not in it */
const TOLD = { page: 0, kind: 'animation-effect', element: 'trigger' }

it('the same button on every slide keeps its effects, and one the master draws is named', async () => {
  const doc = quiz()
  doc.pages.push(...[1, 2].map(() => clonePageMappingIds(doc.pages[0]!, new Map())))
  const own = await exportPptx(doc)
  expect(own.notice).toEqual([])
  expect(sequences(slide(own.bytes))).toHaveLength(2)
  // the deck's own master draws the first question
  const { doc: deck } = await importPptx(own.bytes)
  const q1 = deck.pages[0]!.elements.find((e) => nameOf(e) === 'q1')!
  const layout = deck.masters!.find((m) => m.layout === deck.pages[0]!.layout)!
  layout.page.elements.push({ ...structuredClone(q1), id: 'on-the-layout' })
  q1.master = true
  const shared = await exportPptx(deck)
  await valid(shared.bytes)
  expect(sequences(slide(shared.bytes))).toHaveLength(1)
  const named = { page: 0, kind: 'animation-effect', element: 'trigger' }
  expect(shared.notice).toContainEqual(named)
  // and so does a save onto the file, for an effect given to that button later
  const { doc: again, source } = await importPptx(shared.bytes)
  const base = { bytes: shared.bytes, source, snapshot: structuredClone(again) }
  const button = again.pages[0]!.elements.find((e) => e.master)!
  const title = again.pages[0]!.elements.find((e) => nameOf(e) === 'title')!
  title.animation = click(1, { clickOn: button.id })
  expect((await savePptxOnto(again, base)).notice).toContainEqual(named)
})

describe('a sequence kept as it was in the file (PowerPoint has more than the model)', () => {
  const without = (page: Page, el: CanvasElement) => {
    page.elements = page.elements.filter((e) => e !== el)
  }

  it('goes with the last shape it plays, and the save says so', async () => {
    for (const edit of [onDoubleClick, repeated]) {
      const { doc, base, el } = await opened(edit)
      without(doc.pages[0]!, el('a1'))
      const saved = await savePptxOnto(doc, base)
      await valid(saved.bytes)
      expect(sequences(slide(saved.bytes))).toHaveLength(1)
      expect(saved.notice).toEqual([TOLD])
    }
  })

  it('goes on when its button or its answer is grouped', async () => {
    for (const name of ['q1', 'a1']) {
      const { doc, base, el } = await opened(repeated)
      groupElements(doc.pages[0]!, [el(name).id, el('title').id], 'g')
      const saved = await savePptxOnto(doc, base)
      await valid(saved.bytes)
      expect(sequences(slide(saved.bytes)), name).toHaveLength(2)
      expect(slide(saved.bytes), name).toContain('repeatCount="indefinite"')
      expect(saved.notice, name).toEqual([])
    }
  })

  it('keeps the build entries of its effects when the timing is written again', async () => {
    const builds = (bytes: Uint8Array, spids: unknown) =>
      [...slide(bytes).matchAll(/<p:bldP spid="(\d+)" grpId="(\d+)"/g)]
        .filter((m) => (spids as number[]).includes(Number(m[1])))
        .map((m) => m[2])
    for (const name of ['a2', 'a1', 'q1']) {
      const { bytes, doc, base, el } = await opened(repeated)
      const page = doc.pages[0]!
      const id = el('a1').id
      expect(builds(bytes, base.source.pages[page.id]!.elements[id])).toEqual(['0', '1'])
      // a sequence that goes with its button has none to keep
      if (name === 'q1') without(page, el('q1'))
      el(name === 'q1' ? 'a2' : name).color = '#123456'
      const saved = await savePptxOnto(doc, base)
      await valid(saved.bytes)
      const spids = saved.source.pages[page.id]!.elements[id]
      expect(builds(saved.bytes, spids), name).toEqual(name === 'q1' ? [] : ['0', '1'])
    }
  })

  it('stays beside a new sequence of the same button, over several saves and an import', async () => {
    const { doc, base, el } = await opened(repeated)
    el('title').animation = click(9, { effect: 'zoom', clickOn: el('q1').id })
    let last = base
    for (const color of ['#111111', '#222222', '#333333']) {
      el('q2').color = color
      const saved = await savePptxOnto(doc, last)
      await valid(saved.bytes)
      expect(saved.notice).toEqual([])
      expect(sequences(slide(saved.bytes))).toHaveLength(3)
      expect(slide(saved.bytes).match(/repeatCount="indefinite"/g)).toHaveLength(1)
      last = { bytes: saved.bytes, source: saved.source, snapshot: structuredClone(doc) }
    }
    const again = await importPptx(last.bytes)
    expect(played(again.doc)).toEqual({ title: [['zoom', 'click', 'q1']], a2: PLAYED.a2 })
    expect(lost(again.report)).toEqual([2])
  })

  /** a kept sequence: the elements that start it and that it plays */
  type Kept = { on: string; plays: string[] }
  const parts = (bytes: Uint8Array) => {
    const zip = unzipSync(bytes)
    return (path: string) => strFromU8(zip[path]!)
  }
  /** the element of each shape of a slide, the innermost where a shape has several */
  const elementsBySpid = (from: PptxSource['pages'][string]) =>
    new Map(
      [from.elements, from.children ?? {}].flatMap((ids) =>
        Object.entries(ids).flatMap(([id, spids]) =>
          Array.isArray(spids) ? spids.map((spid) => [spid, id] as const) : [],
        ),
      ),
    )
  const keptOn = (xml: string, from: PptxSource['pages'][string]): Kept[] => {
    const of = elementsBySpid(from)
    const el = (spid?: string) => of.get(Number(spid)) ?? `shape ${spid}`
    // of a timing in two versions, the one we read
    return sequences(xml.replace(/<mc:Fallback>\s*<p:timing>[\s\S]*?<\/mc:Fallback>/, ''))
      .filter((s) => /onDblClick|repeatCount/.test(s))
      .map((s) => ({
        on: el(/<p:stCondLst>[\s\S]*?spid="(\d+)"/.exec(s)?.[1]),
        plays: s
          .split(/(?=<p:cTn\b[^>]*presetClass=)/)
          .slice(1)
          .map((effect) => el(/<p:spTgt spid="(\d+)"/.exec(effect)?.[1])),
      }))
  }
  const all = (els: readonly CanvasElement[]): CanvasElement[] =>
    els.flatMap((e) => (e.type === 'group' ? [e, ...all(e.children)] : [e]))

  const DECKS = [
    ['the quiz, started by a double click', () => opened(onDoubleClick)],
    ['the quiz, repeated', () => opened(repeated)],
    ['the quiz in two versions', () => opened((xml) => inTwoVersions(repeated(xml)))],
    ...[
      resolve(import.meta.dirname, '../../../fixtures/slides/09-transitions-animations.pptx'),
      // more decks with triggers, by hand
      ...(process.env.TRIGGER_DECKS ?? '').split(delimiter).filter(Boolean),
    ].map((path) => [
      path.split('/').at(-1)!,
      async () => {
        const zip = unzipSync(new Uint8Array(readFileSync(path)))
        for (const part of Object.keys(zip))
          if (/^ppt\/slides\/slide\d+\.xml$/.test(part))
            zip[part] = strToU8(repeated(strFromU8(zip[part]!)))
        const bytes = zipSync(zip)
        const { doc, source } = await importPptx(bytes)
        return { doc, base: { bytes, source, snapshot: structuredClone(doc) } }
      },
    ]),
  ] as [string, () => Promise<{ doc: ArtboardDocument; base: PptxBase }>][]

  it.each(DECKS)(
    'is there after any edits unless its shapes are gone, and never goes unsaid: %s',
    { timeout: 120_000 },
    async (_name, open) => {
      const { doc: first, base: start } = await open()
      const read = parts(start.bytes)
      const at = first.pages.findIndex((p) => {
        const from = start.source.pages[p.id]!
        return keptOn(read(from.slide), from).length > 0
      })
      expect(at).toBeGreaterThanOrEqual(0)
      for (let seed = 1; seed <= Number(process.env.TRIGGER_SEEDS ?? 6); seed++) {
        let state = seed * 7919
        const random = (n: number) => {
          state = (state * 48271) % 2147483647
          return state % n
        }
        const doc = structuredClone(first)
        doc.pages.push({ ...structuredClone(doc.pages[at]!), id: 'new', elements: [] })
        const page = doc.pages[at]!
        const from = start.source.pages[page.id]!
        let base = start
        let kept = new Map([[page.id, keptOn(read(from.slide), from)]])
        const done: string[] = []
        for (let save = 0; save < 4; save++) {
          const own = () => page.elements.filter((e) => !e.master)
          const pick = () => own()[random(own().length)]
          const copied = save === 2 && seed % 3 === 0
          if (copied) {
            const ids = new Map<string, string>()
            const copy = clonePageMappingIds(page, ids)
            doc.pages.splice(at + 1, 0, copy)
            const id = (was: string) => ids.get(was) ?? was
            kept.set(
              copy.id,
              kept.get(page.id)!.map((k) => ({ on: id(k.on), plays: k.plays.map(id) })),
            )
            done.push('copy the slide')
          } else
            for (let n = 1 + random(2); n; n--) {
              const el = pick()
              const other = pick()
              if (!el || !other) continue
              const edits: [string, () => void][] = [
                ['delete', () => without(page, el)],
                ['group', () => el !== other && groupElements(page, [el.id, other.id], uid())],
                ['ungroup', () => el.type === 'group' && ungroupElements(doc, page, [el.id])],
                ['duplicate', () => page.elements.push(cloneElement(el, 20))],
                [
                  'move to another slide',
                  () => {
                    without(page, el)
                    doc.pages.at(-1)!.elements.push(cloneElement(el))
                  },
                ],
                ['start by a click on', () => (el.animation = click(9, { clickOn: other.id }))],
                ['fade', () => (el.opacity = 0.1 + random(80) / 100)],
              ]
              const [name, edit] = edits[random(edits.length)]!
              done.push(`${name} ${el.id} ${other.id}`)
              edit()
            }
          const said = `seed ${seed}: ${done.join(', ')}`
          const saved = await savePptxOnto(doc, base)
          await valid(saved.bytes)
          const written = parts(saved.bytes)
          const next = new Map<string, Kept[]>()
          for (const [index, p] of doc.pages.entries()) {
            const now = saved.source.pages[p.id]!
            next.set(p.id, keptOn(written(now.slide), now))
            // not read yet: another slide, or one the save took for a copy of another
            if (!kept.has(p.id)) continue
            const els = new Map(all(p.elements).map((e) => [e.id, e]))
            const before = kept.get(p.id)!
            const there = before
              .filter((k) => els.has(k.on))
              .map((k) => ({ ...k, plays: k.plays.filter((id) => els.has(id)) }))
              .filter((k) => k.plays.length)
            // a group written flattened is its first child's shape from then on
            const shaped = new Set(elementsBySpid(now).values())
            const flat = (id: string): string => {
              const el = els.get(id)
              return el?.type === 'group' && !shaped.has(id) ? flat(el.children[0]!.id) : id
            }
            const known = there.map((k) => ({ on: flat(k.on), plays: k.plays.map(flat) }))
            expect(next.get(p.id), said).toEqual(known)
            // a clip's own click to play goes with it unsaid
            const count = (list: Kept[]) =>
              list.reduce((n, k) => n + k.plays.filter((id) => id !== k.on).length, 0)
            const told = saved.notice.some((n) => n.page === index && n.element === 'trigger')
            if (count(known) < count(before)) expect(told, said).toBe(true)
            else if (JSON.stringify(known) === JSON.stringify(there)) expect(told, said).toBe(false)
          }
          kept = next
          base = { bytes: saved.bytes, source: saved.source, snapshot: structuredClone(doc) }
        }
      }
    },
  )
})
