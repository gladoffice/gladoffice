// SPDX-License-Identifier: Apache-2.0
// PowerPoint's animation presets (docs/spec/pptx-mapping.md, Animation presets).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createShape,
  createText,
  effectOf,
  type ArtboardDocument,
  type ElementAnimation,
  type ShapeElement,
} from '@gladoffice/artboard/model'
import {
  elementSpid,
  getSlideAnimations,
  openPptx,
  savePptx,
  setSlideAnimations,
  type SlideAnimation,
} from '@gladoffice/pptx-engine'
import {
  ANIM_PRESET_KINDS,
  MOTION_PATH_PRESETS,
  animPresetOf,
  animVariantsById,
} from '@gladoffice/pptx-engine/anim-presets'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

type Effect = Partial<SlideAnimation> & Pick<SlideAnimation, 'effect'>

const boxes = (n: number) => {
  const doc = createDocument({ width: 960, height: 540 })
  doc.pages[0]!.elements = Array.from({ length: n }, () =>
    createShape({ shapeId: 'rect', x: 100, y: 100, width: 200, height: 100 }),
  )
  return doc
}

/** a deck with one shape for each effect, written as PowerPoint writes it */
async function deck(effects: Effect[]): Promise<Uint8Array> {
  const opened = await openPptx((await exportPptx(boxes(effects.length))).bytes)
  const slide = opened.deck.slides[0]!
  setSlideAnimations(
    slide,
    effects.map((a, i) => ({
      spid: elementSpid(slide.elements[i]!)!,
      trigger: 'onClick',
      durationMs: 700,
      delayMs: 0,
      ...a,
    })),
  )
  return savePptx(opened)
}

const written = async (bytes: Uint8Array) =>
  getSlideAnimations((await openPptx(bytes)).deck.slides[0]!)

/** the behaviours and preset ids of each effect, without the shapes' and nodes' own numbers */
const timing = (bytes: Uint8Array) =>
  strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)
    .match(/<p:timing\b[\s\S]*<\/p:timing>/)![0]
    .replace(/ (id|spid|grpId)="\d+"/g, '')
    .split(/(?=<p:cTn presetID)/)

const imported = async (effects: Effect[]) => {
  const { doc, report } = await importPptx(await deck(effects))
  const approx = report.items.find((i) => i.code === 'animation.effect')?.count ?? 0
  return { doc, approx, animations: doc.pages[0]!.elements.map((e) => e.animation!) }
}

/** the effect the editor's own animation is saved as */
const own = async (animation: Partial<ElementAnimation> & Pick<ElementAnimation, 'effect'>) => {
  const doc = boxes(1)
  doc.pages[0]!.elements[0]!.animation = {
    duration: 500,
    delay: 0,
    trigger: 'click',
    order: 1,
    ...animation,
  }
  const saved = await exportPptx(doc)
  const [effect] = await written(saved.bytes)
  return { ...effect, notice: saved.notice.map((n) => n.element) }
}

/** each preset with each of its Effect Options; an amount is not in the preset's ids */
const ALL: Effect[] = ANIM_PRESET_KINDS.flatMap((effect) => {
  const { cls, id } = animPresetOf(effect)!
  const ids = effect === 'shapeIn' || effect === 'shapeOut' ? [4, 6, 8, 13] : [id]
  const variants = effect === 'transparency' ? [] : ids.flatMap((n) => animVariantsById(cls, n))
  return [
    { effect },
    ...variants.flatMap((v) => (v.kind === effect ? [{ effect, variant: v.variant }] : [])),
  ]
})

describe('PowerPoint animation presets (docs/spec/pptx-mapping.md, Animation presets)', () => {
  it('every preset, with its options, plays as an effect of its class and is saved as it was', async () => {
    const { doc, animations } = await imported(ALL)
    const kind = { entr: 'entrance', emph: 'emphasis', exit: 'exit' } as const
    expect(animations.map((a) => effectOf(a.effect).kind)).toEqual(
      ALL.map((a) => kind[animPresetOf(a.effect, a.variant)!.cls]),
    )
    const saved = await exportPptx(doc)
    expect(saved.notice).toEqual([])
    expect(timing(saved.bytes)).toEqual(timing(await deck(ALL)))
    if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
  })

  it('every preset path keeps its name while its path is the same', async () => {
    const paths = MOTION_PATH_PRESETS.map((p) => ({
      effect: 'motionPath' as const,
      motionPath: p.path,
      pathPreset: p.id,
    }))
    const { doc, approx, animations } = await imported(paths)
    expect(approx).toBe(0)
    animations[0]!.path = 'M0 0 L100 0'
    const saved = await exportPptx(doc)
    expect((await written(saved.bytes)).map((a) => a.pathPreset)).toEqual([
      undefined,
      ...paths.slice(1).map((p) => p.pathPreset),
    ])
    if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
  })

  it.each([
    ['splitIn', undefined, 'barn-door', { inward: true }],
    ['splitIn', 'horizontalOut', 'barn-door', { axis: 'horizontal' }],
    ['shapeIn', 'out', 'iris', undefined],
    ['shapeIn', 'out+box', 'iris', { shape: 'rectangle' }],
    ['shapeIn', 'out+diamond', 'iris', { shape: 'diamond' }],
    ['shapeIn', 'out+plus', 'iris', { shape: 'cross' }],
    ['wheel', undefined, 'wheel', undefined],
    ['wheel', '4', 'wheel', { spokes: 4 }],
    ['shrinkTurn', undefined, 'shrink-turn', undefined],
  ] as const)('%s %s plays as %s %j, exactly', async (effect, variant, plays, params) => {
    const { approx, animations } = await imported([{ effect, ...(variant ? { variant } : {}) }])
    expect(animations[0]!.effect).toBe(plays)
    expect(animations[0]!.params).toEqual(params)
    expect(approx).toBe(0)
    // the editor's own effect is written as the same
    const saved = await own({ effect: plays, ...(params ? { params } : {}) })
    expect(saved).toMatchObject({ effect, notice: [] })
    expect(saved.variant).toBe(variant)
  })

  it.each([
    ['blinds', 'vertical', 'blinds', { axis: 'vertical' }],
    ['peekIn', 'right', 'wipe', { from: 'right' }],
    ['peekOut', 'top', 'wipe-out', { to: 'top' }],
    ['strips', 'leftUp', 'diagonal-wipe', { from: 'right' }],
    ['shapeIn', 'diamond', 'iris', { shape: 'diamond' }],
    // the show's player has it (preset-player.test.ts), so nothing is lost
    ['zoom', 'out', 'zoom', undefined, 0],
  ] as const)(
    '%s %s plays as %s %j, its nearest, and stays itself',
    async (effect, variant, plays, params, listed: number = 1) => {
      const { doc, approx, animations } = await imported([{ effect, variant }])
      expect(animations[0]).toMatchObject({ effect: plays, ...(params ? { params } : {}) })
      expect(approx).toBe(listed)
      const [saved] = await written((await exportPptx(doc)).bytes)
      expect(saved).toMatchObject({ effect, variant })
    },
  )

  it('a changed side writes the option that names it, and another effect its own preset', async () => {
    const { doc, animations } = await imported([
      { effect: 'peekIn' },
      { effect: 'strips', variant: 'leftUp' },
      { effect: 'randomBars', variant: 'vertical' },
      { effect: 'blinds' },
      { effect: 'shapeIn' },
    ])
    animations[0]!.params = { from: 'top' }
    animations[1]!.params = { from: 'left' }
    animations[2]!.params = {}
    animations[3]!.effect = 'zoom'
    animations[4]!.params = { shape: 'cross' }
    const saved = await written((await exportPptx(doc)).bytes)
    expect(saved.map((a) => [a.effect, a.variant])).toEqual([
      ['peekIn', 'top'],
      ['strips', 'rightDown'],
      ['randomBars', undefined],
      ['zoom', undefined],
      ['shapeIn', 'out+plus'],
    ])
  })

  it('a preset that cannot say what was changed gives way to the effect itself', async () => {
    const bytes = await deck([
      { effect: 'wedge' },
      { effect: 'splitOut' },
      { effect: 'boldReveal' },
    ])
    const { doc, source } = await importPptx(bytes)
    const base = { bytes, source, snapshot: structuredClone(doc) }
    const [wedge, split, bold] = doc.pages[0]!.elements.map((e) => e.animation!)
    wedge!.params = { spokes: 4 }
    split!.params = { to: 'right' }
    bold!.duration = 1250
    const back = (await importPptx((await savePptxOnto(doc, base)).bytes)).doc.pages[0]!.elements
    expect(back.map((e) => e.animation)).toMatchObject([
      { effect: 'wheel', params: { spokes: 4 } },
      { effect: 'wipe-out', params: { to: 'right' } },
      { effect: bold!.effect, duration: 1250 },
    ])
  })

  it('a preset the gallery no longer has, and one set otherwise in the file, keep their XML in a slide written again', async () => {
    const zip = unzipSync(
      await deck([
        { effect: 'fade' },
        { effect: 'flyIn' },
        { effect: 'wedge' },
        { effect: 'fade' },
      ]),
    )
    const path = 'ppt/slides/slide1.xml'
    // Flash Once and Crawl In of PowerPoint 2003, and a Wedge that repeats
    zip[path] = strToU8(
      strFromU8(zip[path]!)
        .replace(/presetID="10"/, 'presetID="11"')
        .replace(/presetID="2"/, 'presetID="7"')
        .replace(/(presetID="20" )/, '$1repeatCount="3000" '),
    )
    const bytes = zipSync(zip)
    const { doc, source } = await importPptx(bytes)
    const base = { bytes, source, snapshot: structuredClone(doc) }
    const [flash, crawl, wedge, last] = doc.pages[0]!.elements as ShapeElement[]
    // one shape is written again, two effects change places, and the last is another one
    flash!.fill = '#00aa00'
    crawl!.animation!.order = 3
    wedge!.animation!.order = 2
    last!.animation = { ...last!.animation!, effect: 'zoom' }
    const saved = await savePptxOnto(doc, base)
    const [was, now] = [timing(bytes), timing(saved.bytes)].map((parts) =>
      parts.slice(1).map((p) => p.match(/^<p:cTn[\s\S]*?<\/p:childTnLst><\/p:cTn>/)![0]),
    )
    expect(now!.slice(0, 3)).toEqual([was![0], was![2], was![1]])
    expect(now![3]).toContain('presetID="23"')
    expect(saved.notice).toEqual([])
    if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])

    // an effect that no longer does what it did is written as what it plays as
    crawl!.animation!.duration = 2000
    const again = await savePptxOnto(doc, base)
    expect(timing(again.bytes).join('')).not.toContain('presetID="7"')
  })

  it('an effect with a repeat, Auto-reverse or another amount goes with what it does, not with its place', async () => {
    const path = 'ppt/slides/slide1.xml'
    /** two shapes with these effects of the file, the second's a Zoom; `edit` changes the XML */
    const open = async (effects: Partial<SlideAnimation>[], edit: (xml: string) => string) => {
      const zip = unzipSync(await deck([{ effect: 'fade' }, { effect: 'zoom' }]))
      const opened = await openPptx(zipSync(zip))
      const [one, two] = opened.deck.slides[0]!.elements.map((e) => elementSpid(e)!)
      const all = [...effects.map((e) => ({ spid: one, ...e })), { spid: two, effect: 'zoom' }]
      setSlideAnimations(
        opened.deck.slides[0]!,
        all.map(
          (e) => ({ trigger: 'onClick', durationMs: 700, delayMs: 0, ...e }) as SlideAnimation,
        ),
      )
      const out = unzipSync(await savePptx(opened))
      out[path] = strToU8(edit(strFromU8(out[path]!)))
      const bytes = zipSync(out)
      const { doc, source } = await importPptx(bytes)
      return { doc, base: { bytes, source, snapshot: structuredClone(doc) } }
    }
    /** presetID and repeat of each effect the save wrote, after the Zoom got a delay */
    const saved = async ({ doc, base }: { doc: ArtboardDocument; base: PptxBase }) => {
      doc.pages[0]!.elements[1]!.animation!.delay += 100
      const { bytes, notice, source } = await savePptxOnto(doc, base)
      const xml = strFromU8(unzipSync(bytes)[path]!)
      const effects = [...xml.matchAll(/<p:cTn [^>]*presetID="(\d+)"[^>]*>/g)].map(
        (m) => m[1] + (/repeatCount="\d+"|autoRev="1"/.exec(m[0])?.[0] ?? ''),
      )
      return { effects, xml, notice, base: { bytes, source, snapshot: structuredClone(doc) } }
    }
    const repeat = (n: number) => (xml: string) => {
      let i = 0
      return xml.replace(/presetID="8" /g, (m) => (++i === n ? `${m}repeatCount="3000" ` : m))
    }
    const spun = '8repeatCount="3000"'

    // played in another order than the page lists them, over two saves
    const first = await open([{ effect: 'fade' }, { effect: 'spin' }], repeat(1))
    const one = first.doc.pages[0]!.elements[0]!
    one.animation!.order = 2
    one.animations![0]!.order = 1
    const once = await saved(first)
    expect(once.effects).toEqual([spun, '10', '23'])
    expect((await saved({ doc: first.doc, base: once.base })).effects).toEqual([spun, '10', '23'])

    // two that do the same: the second keeps its repeat, until it is taken off
    const twins = await open([{ effect: 'spin' }, { effect: 'spin' }], repeat(2))
    expect((await saved(twins)).effects).toEqual(['8', spun, '23'])
    delete twins.doc.pages[0]!.elements[0]!.animations
    const left = await saved(twins)
    expect(left.effects).toEqual(['8', '23'])
    expect(left.notice).toEqual([])

    // a quarter turn, and a fade there and back
    const amounts = await open([{ effect: 'spin' }, { effect: 'fade' }], (xml) =>
      xml
        .replace('by="21600000"', 'by="5400000"')
        .replace(/presetID="10" /, 'presetID="10" autoRev="1" '),
    )
    const kept = await saved(amounts)
    expect(kept.effects).toEqual(['8', '10autoRev="1"', '23'])
    expect(kept.xml).toContain('by="5400000"')
  })

  it('a repeat stays beside a By Paragraph build, and goes with a notice when its path is another on a wider slide', async () => {
    const made = createDocument({ width: 960, height: 540 })
    const lines = createText({ text: 'One\nTwo', x: 0, y: 0, width: 400 })
    const step = { duration: 700, delay: 0, trigger: 'click' as const }
    lines.animation = { effect: 'fade', ...step, order: 1, byParagraph: true }
    lines.animations = [{ effect: 'spin', ...step, order: 3 }]
    const box = createShape({ shapeId: 'rect', x: 500, y: 100, width: 100, height: 100 })
    box.animation = { effect: 'path', path: 'M 0 0 L 240 0', ...step, order: 4 }
    made.pages[0]!.elements = [lines, box]
    const zip = unzipSync((await exportPptx(made)).bytes)
    const path = 'ppt/slides/slide1.xml'
    zip[path] = strToU8(
      strFromU8(zip[path]!).replace(
        /(presetID="8"|presetClass="path") /g,
        '$1 repeatCount="3000" ',
      ),
    )
    const bytes = zipSync(zip)
    const { doc, source } = await importPptx(bytes)
    const base = { bytes, source, snapshot: structuredClone(doc) }
    const repeats = (saved: Uint8Array) =>
      strFromU8(unzipSync(saved)[path]!).match(/repeatCount="3000"/g)?.length ?? 0
    const all = repeats(bytes)
    doc.pages[0]!.elements[1]!.animation!.delay = 100
    const same = await savePptxOnto(doc, base)
    expect([repeats(same.bytes), same.notice]).toEqual([all, []])

    doc.width *= 2
    const wide = await savePptxOnto(doc, base)
    expect(repeats(wide.bytes)).toBeLessThan(all)
    expect(wide.notice.map((n) => n.element)).toEqual(['path'])
    const back = (await importPptx(wide.bytes)).doc.pages[0]!.elements[1]!
    expect(back.animation!.path).toBe(doc.pages[0]!.elements[1]!.animation!.path)
  })

  it('what follows a repeated effect waits for its repeats', async () => {
    const zip = unzipSync(
      await deck([{ effect: 'spin' }, { effect: 'zoom', trigger: 'afterPrev' }]),
    )
    const path = 'ppt/slides/slide1.xml'
    const xml = strFromU8(zip[path]!)
    expect(xml).toContain('delay="700"')
    zip[path] = strToU8(
      xml
        .replace('presetID="8" ', 'presetID="8" repeatCount="3000" ')
        .replace('delay="700"', 'delay="2100"'),
    )
    const { doc } = await importPptx(zipSync(zip))
    expect(doc.pages[0]!.elements[1]!.animation!.delay).toBe(2100)
  })

  it('paragraphs with other options of one preset stay apart', async () => {
    const made = createDocument({ width: 960, height: 540 })
    made.pages[0]!.elements = [createText({ text: 'One\nTwo', x: 0, y: 0, width: 400 })]
    const file = await openPptx((await exportPptx(made)).bytes)
    const slide = file.deck.slides[0]!
    const spid = elementSpid(slide.elements[0]!)!
    const line = { spid, effect: 'wheel', trigger: 'onClick', durationMs: 500, delayMs: 0 } as const
    setSlideAnimations(slide, [
      { ...line, paragraph: 0, variant: '2' },
      { ...line, paragraph: 1, variant: '4' },
    ])
    const [text] = (await importPptx(await savePptx(file))).doc.pages[0]!.elements
    const effects = [text!.animation!, ...(text!.animations ?? [])]
    expect(effects.map((a) => a.params)).toEqual([
      { spokes: 2, paragraph: 0 },
      { spokes: 4, paragraph: 1 },
    ])
  })

  it('an iris off the centre is a Circle, and a wheel with five spokes a Wheel, both listed', async () => {
    expect(await own({ effect: 'iris', params: { x: 20 } })).toMatchObject({
      effect: 'shapeIn',
      notice: ['iris'],
    })
    expect(await own({ effect: 'wheel', params: { spokes: 5 } })).toMatchObject({
      effect: 'wheel',
      notice: ['wheel'],
    })
  })
})

describe('the effects PowerPoint has too', () => {
  it('iris opens a rectangle, a diamond or a cross from the centre', () => {
    const at = (params: Record<string, unknown>) =>
      effectOf('iris').keyframes!({ params, box: { width: 100, height: 50 } } as never)
    expect(at({ shape: 'rectangle' }).map((k) => k.inset)).toEqual([
      [50, 50, 50, 50],
      [0, 0, 0, 0],
    ])
    expect(at({ shape: 'diamond' })[1]!.polygon).toEqual([50, -50, 150, 50, 50, 150, -50, 50])
    const cross = at({ shape: 'cross' })
    expect(cross[0]!.polygon!.length).toBe(24)
    // a cross on the way: its arms at the edges, its middle half open
    expect(cross[1]!.polygon!.slice(0, 6)).toEqual([25, 0, 75, 0, 75, 25])
    expect(cross[2]!.polygon!.every((v) => v === 0 || v === 100)).toBe(true)
    expect(at({})[0]!.circle).toEqual([0, 50, 50])
  })

  it('wheel sweeps its spokes round the centre', () => {
    const at = (spokes: number, p: number) =>
      effectOf('wheel').sample!(p, { params: { spokes } } as never).polygon!
    // a wedge: the centre and 13 points on its arc, the same count at any progress
    expect(at(1, 0).length).toBe(28)
    expect(at(1, 1).length).toBe(28)
    expect(at(4, 0.5).length).toBe(4 * 28)
    expect(at(1, 0).slice(0, 4)).toEqual([50, 50, 50, -22])
  })

  it('barn-door opens from the middle line, or closes in from the edges', () => {
    const at = (params: Record<string, unknown>) =>
      effectOf('barn-door').keyframes!({ params, box: { width: 100, height: 50 } } as never)
    expect(at({}).map((k) => k.polygon)).toEqual([
      [50, 0, 50, 0, 50, 100, 50, 100],
      [0, 0, 100, 0, 100, 100, 0, 100],
    ])
    expect(at({ axis: 'horizontal' })[0]!.polygon).toEqual([0, 50, 0, 50, 100, 50, 100, 50])
    const inward = at({ inward: true })
    expect(inward[0]!.polygon).toEqual([
      0, 0, 0, 0, 0, 100, 100, 100, 100, 0, 100, 0, 100, 100, 0, 100,
    ])
    expect(inward[1]!.polygon!.length).toBe(16)
  })
})
