// SPDX-License-Identifier: Apache-2.0
// PowerPoint's presets on text, letter by letter, and those that change its look
// (docs/spec/pptx-mapping.md, Animation presets): the time nodes the .pptx has against what
// the page's timeline shows.
import { strFromU8, unzipSync } from 'fflate'
import { beforeAll, describe, expect, it } from 'vitest'
import type { MotionFrame } from '@gladoffice/artboard/animation/frame'
import { loadPresetPlayer } from '@gladoffice/artboard/animation/preset-player'
import { reduceTimeline } from '@gladoffice/artboard/animation/reduce'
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
  getSlideAnimations,
  openPptx,
  savePptx,
  setSlideAnimations,
  type SlideAnimation,
} from '@gladoffice/pptx-engine'
import { animFrameAt, parProgram } from '@gladoffice/pptx-engine/anim-behaviors'
import { animPresetOf } from '@gladoffice/pptx-engine/anim-presets'
import { exportPptx, importPptx } from '../src/index'

type Effect = Partial<SlideAnimation> & Pick<SlideAnimation, 'effect'>

const PAGE = { width: 960, height: 540 }
const TEXT = 'Hey you'
const LETTERS = 6
const label = (over = {}) =>
  createText({ text: TEXT, x: 96, y: 108, width: 400, fontSize: 40, color: '#102030', ...over })

/** a slide of one element with these effects on it, one after the other */
async function deck(effects: Effect[], el: CanvasElement = label()) {
  const doc = createDocument(PAGE)
  doc.pages[0]!.elements = [el]
  const opened = await openPptx((await exportPptx(doc)).bytes)
  const slide = opened.deck.slides[0]!
  const spid = elementSpid(slide.elements[0]!)!
  setSlideAnimations(
    slide,
    effects.map((a) => ({
      spid,
      trigger: 'onClick',
      durationMs: animPresetOf(a.effect)?.dur ?? 500,
      delayMs: 0,
      ...a,
    })),
  )
  return savePptx(opened)
}

const timelineOf = (doc: ArtboardDocument) =>
  buildTimeline(doc.pages[0]!, pageContext(doc, doc.pages[0]!))
const listed = (report: Awaited<ReturnType<typeof importPptx>>['report']) =>
  report.items.find((i) => i.code === 'animation.effect')?.count ?? 0

/** the letters `ms` after the last click, the ones before it long done */
function letters(doc: ArtboardDocument, ms: number, timeline = timelineOf(doc)): MotionFrame[] {
  const clicks = timeline.clicks.map((_, k) => (k < timeline.clicks.length - 1 ? -1e6 : 0))
  const state = sampleTimeline(timeline, ms, { clicks })
  const st = [...state.values()].find((s) => s.segments)
  return st?.segments ?? []
}

const program = (bytes: Uint8Array) =>
  parProgram(
    /<p:par><p:cTn [^>]*presetID=(?:(?!<p:par>)[\s\S])*?<\/p:par>/.exec(
      strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!),
    )![0],
  )!

describe('PowerPoint presets on text (docs/spec/pptx-mapping.md, Animation presets)', () => {
  beforeAll(async () => {
    registerArtboardCapabilities({ pptxPlayer: () => import('../src/preset-player') })
    await loadPresetPlayer((await importPptx(await deck([{ effect: 'whip' }]))).doc.pages)
  })

  it.each([
    ...(['drop', 'flip', 'whip', 'shimmer', 'wave'] as const),
    ...(['dropOut', 'flipOut', 'whipOut'] as const),
    ...(['growWithColor', 'brushColor', 'underline', 'boldReveal', 'boldFlash'] as const),
  ])('%s plays the time nodes of the file on each letter, one after the other', async (effect) => {
    const bytes = await deck([{ effect: effect as SlideAnimation['effect'] }])
    const { doc, report } = await importPptx(bytes)
    expect(listed(report)).toBe(0)
    const file = program(bytes)
    const wait = file.build?.stepMs ?? 0
    const text = doc.pages[0]!.elements[0]!
    const em = text.type === 'text' ? text.fontSize : 0
    const box = {
      x: (text.x + text.width / 2) / PAGE.width,
      y: (text.y + text.height / 2) / PAGE.height,
      w: (em * 0.5) / PAGE.width,
      h: (em * 1.2) / PAGE.height,
    }
    const entrance = /^(?:drop|flip|whip)$/.test(effect)
    const run = Math.max(1, file.durMs)
    expect(timelineOf(doc).clicks[0]![0]!.duration).toBeCloseTo(run + wait * (LETTERS - 1), 3)
    for (const share of [0.13, 0.37, 0.55, 0.81, 0.97]) {
      const ms = share * (run + wait * (LETTERS - 1)) - 0.25
      const now = letters(doc, ms)
      expect(now).toHaveLength(LETTERS)
      now.forEach((letter, i) => {
        const local = ms - i * wait
        const f = animFrameAt(file, Math.min(local, file.durMs || local), box)
        const at = `letter ${i} at ${ms} ms`
        // a letter that waits is not there yet, or as it was
        const seen = local < 0 ? !entrance : f.visible !== false
        expect(letter.opacity ?? 1, `opacity of ${at}`).toBeCloseTo(seen ? f.opacity : 0, 1)
        if (!seen || local < 0) return
        const [w, h] = letter.wh ?? [letter.scale ?? 1, letter.scale ?? 1]
        expect(Math.abs((letter.x ?? 0) - f.dx * PAGE.width), `x of ${at}`).toBeLessThan(1)
        expect(Math.abs((letter.y ?? 0) - f.dy * PAGE.height), `y of ${at}`).toBeLessThan(1)
        expect(Math.abs(w - f.scaleX), `width of ${at}`).toBeLessThan(0.02)
        expect(Math.abs(h - f.scaleY), `height of ${at}`).toBeLessThan(0.02)
        expect(letter.fs ?? 1, `size of ${at}`).toBeCloseTo(f.text?.size ?? 1, 1)
        expect((letter.fw ?? 0) > 0, `weight of ${at}`).toBe(!!f.text?.bold)
        expect((letter.ul ?? 0) > 0, `underline of ${at}`).toBe(!!f.text?.underline)
        if (f.colors.text) expect(letter.fc, `colour of ${at}`).toHaveLength(4)
      })
    }
  })

  it('a text style stays, under a later effect of the same text too, and at once with less motion', async () => {
    const { doc } = await importPptx(
      await deck([{ effect: 'underline' }, { effect: 'wave' }, { effect: 'growWithColor' }]),
    )
    const all = timelineOf(doc)
    const upTo = (n: number) => ({ ...all, clicks: all.clicks.slice(0, n) })
    expect(letters(doc, 1e5, upTo(1)).every((l) => l.ul === 1)).toBe(true)
    const waving = letters(doc, 200, upTo(2))
    expect(waving.every((l) => l.ul === 1)).toBe(true)
    expect(waving.some((l) => l.y)).toBe(true)
    expect(letters(doc, 1e5, upTo(2)).every((l) => l.ul === 1)).toBe(true)
    const grown = letters(doc, 1e5)
    expect(grown.every((l) => l.ul === 1 && l.fs === 1.5 && l.fc)).toBe(true)
    const still = letters(doc, 0, reduceTimeline(all, 'reduced'))
    expect(still).toHaveLength(LETTERS)
    expect(still.every((l) => l.ul === 1 && l.fs === 1.5)).toBe(true)
  })

  it('what follows a preset played by letters waits for its last letter', async () => {
    const { doc } = await importPptx(
      await deck([
        { effect: 'drop' },
        // PowerPoint's own files have the letters' wait in the start of what follows
        { effect: 'pulse', trigger: 'afterPrev', delayMs: 500 * (LETTERS - 1) },
      ]),
    )
    const [drop, pulse] = timelineOf(doc).clicks[0]!
    expect(drop!.duration).toBe(1000 + 500 * (LETTERS - 1))
    expect(pulse!.delay).toBe(drop!.duration)
  })

  it('a By Paragraph build of letters keeps its paragraphs apart in the file, and comes back as one', async () => {
    const file = await deck([{ effect: 'drop' }], label({ text: 'One\nThree\nGo' }))
    const wait = program(file).build!.stepMs!
    const { doc } = await importPptx(file)
    const text = doc.pages[0]!.elements[0]!
    Object.assign(text.animation!, { byParagraph: true, trigger: 'auto', order: 0 })
    const bytes = (await exportPptx(doc)).bytes
    const written = getSlideAnimations((await openPptx(bytes)).deck.slides[0]!)
    expect(written.map((a) => [a.paragraph, a.trigger, a.delayMs])).toEqual([
      [0, 'afterPrev', 0],
      [1, 'afterPrev', wait * 2],
      [2, 'afterPrev', wait * 4],
    ])
    const again = (await importPptx(bytes)).doc
    const back = again.pages[0]!.elements[0]!
    expect([back.animation?.byParagraph, back.animations]).toEqual([true, undefined])
    expect(timelineOf(again).auto.map((s) => s.delay)).toEqual(
      timelineOf(doc).auto.map((s) => s.delay),
    )
  })

  it('a letter that waits keeps the colour it has: its run’s, or an earlier effect’s', async () => {
    for (const effect of ['brushColor', 'growWithColor'] as const) {
      const { doc } = await importPptx(await deck([{ effect }]))
      const now = letters(doc, 5)
      expect(now[0]!.fc, effect).toHaveLength(4)
      expect(
        now.slice(1).map((l) => l.fc),
        effect,
      ).toEqual(Array(LETTERS - 1).fill(undefined))
    }
    const { doc } = await importPptx(
      await deck([{ effect: 'brushColor' }, { effect: 'growWithColor' }]),
    )
    const brushed = letters(doc, 1e5, {
      ...timelineOf(doc),
      clicks: timelineOf(doc).clicks.slice(0, 1),
    })
    expect(letters(doc, 5).at(-1)!.fc).toEqual(brushed.at(-1)!.fc)
  })

  it('what follows a text style on a shape with text waits for its last letter', async () => {
    const shape = createShape({ shapeId: 'rect', x: 96, y: 108, width: 192, height: 108 })
    const group = {
      ...createShape({ x: 96, y: 108, width: 192, height: 108 }),
      type: 'group',
      children: [{ ...shape, x: 0, y: 0 }, label({ x: 0, y: 0, width: 192 })],
    } as unknown as CanvasElement
    const { durMs, build } = program(await deck([{ effect: 'underline' }], group))
    const delayMs = build!.stepMs! * (LETTERS - 1)
    const { doc } = await importPptx(
      await deck(
        [{ effect: 'underline' }, { effect: 'pulse', trigger: 'afterPrev', delayMs }],
        group,
      ),
    )
    const el = doc.pages[0]!.elements[0]!
    expect(el.type).toBe('group')
    expect(el.animations![0]!.delay).toBe(durMs + build!.stepMs! * (LETTERS - 1))
  })

  it('a shape with text plays as one shape, and its text letter by letter inside it', async () => {
    const shape = createShape({ shapeId: 'rect', x: 0, y: 0, width: 192, height: 108 })
    const group = (text: CanvasElement) =>
      ({
        ...createShape({ x: 96, y: 108, width: 192, height: 108 }),
        ...{ type: 'group', children: [shape, text] },
      }) as unknown as CanvasElement
    for (const effect of ['drop', 'dropOut'] as const) {
      const bytes = await deck([{ effect }], group(label({ x: 0, y: 0, width: 192 })))
      const { doc, report } = await importPptx(bytes)
      expect(listed(report), effect).toBe(0)
      const own = doc.pages[0]!.elements[0]!
      const [body, text] = own.type === 'group' ? own.children : []
      const timeline = timelineOf(doc)
      const at = (ms: number) => sampleTimeline(timeline, ms, { clicks: [0] })
      const file = program(bytes)
      const all = file.durMs + file.build!.stepMs * (LETTERS - 1)
      for (const ms of [200, 700, file.durMs - 50]) {
        const now = at(ms)
        const box = { x: 0.2, y: 0.3, w: 0.2, h: 0.2 }
        const f = animFrameAt(file, ms, box)
        expect(now.get(body!.id)!.y ?? 0, `${effect} ${ms}`).toBeCloseTo(f.dy * PAGE.height, 0)
        expect(now.get(own.id)!.y ?? 0).toBe(0)
        expect(now.get(text!.id)!.y ?? 0).toBe(0)
        expect(new Set(now.get(text!.id)!.segments!.map((l) => l.y ?? 0)).size).toBeGreaterThan(1)
      }
      // the last letter is still on its way when the shape is done
      expect(at(all - 20).get(own.id)!.visible).toBe(true)
      expect(at(all - 20).get(text!.id)!.segments).toHaveLength(LETTERS)
      expect(at(all + 20).get(own.id)!.visible).toBe(effect === 'drop')
      expect(program((await exportPptx(doc)).bytes)).toEqual(file)
    }
    // shown again after it has left, or a group of anything else: it moves whole
    const back = await importPptx(
      await deck([{ effect: 'dropOut' }, { effect: 'drop' }], group(label())),
    )
    expect(timelineOf(back.doc).clicks.map((c) => c.length)).toEqual([1, 1])
    const el = back.doc.pages[0]!.elements[0]!
    if (el.type === 'group') el.children.push({ ...shape, id: 'more' })
    delete el.animations
    expect(timelineOf(back.doc).clicks[0]).toHaveLength(1)
    // shown by an effect before it: its parts would wait hidden for their own
    const twice = await importPptx(
      await deck(
        [{ effect: 'fade' }, { effect: 'drop' }],
        group(label({ x: 0, y: 0, width: 192 })),
      ),
    )
    expect(timelineOf(twice.doc).clicks.map((c) => c.length)).toEqual([1, 1])
    // a caption beside the shape is no text of it
    const beside = await importPptx(
      await deck([{ effect: 'drop' }], group(label({ x: 220, y: 0, width: 100 }))),
    )
    expect(timelineOf(beside.doc).clicks[0]).toHaveLength(1)
  })

  it.each(['swivel', 'growTurn', 'fadedZoomOut'] as const)(
    '%s, which has no wait, turns each letter about itself, all together',
    async (effect) => {
      const bytes = await deck([{ effect }])
      const { doc, report } = await importPptx(bytes)
      expect(listed(report)).toBe(0)
      const file = program(bytes)
      expect(file.build!.stepMs).toBe(0)
      const [step] = timelineOf(doc).clicks[0]!
      expect([step!.duration, step!.seg!.n, step!.seg!.st]).toEqual([file.durMs, LETTERS, 0])
      const ms = 0.3 * file.durMs
      const now = letters(doc, ms)
      const f = animFrameAt(file, ms, { x: 0.3, y: 0.3, w: 20 / PAGE.width, h: 48 / PAGE.height })
      for (const letter of now) {
        const [w, h] = letter.wh ?? [letter.scale ?? 1, letter.scale ?? 1]
        expect(Math.abs(w - f.scaleX)).toBeLessThan(0.02)
        expect(Math.abs(h - f.scaleY)).toBeLessThan(0.02)
        expect(Math.abs((letter.rotate ?? 0) - f.rotationDeg)).toBeLessThan(0.5)
      }
      expect(program((await exportPptx(doc)).bytes)).toEqual(file)
    },
  )

  it('a text whose letters would only move together plays whole', async () => {
    const { doc } = await importPptx(await deck([{ effect: 'ascend' }, { effect: 'peekIn' }]))
    for (const [step] of timelineOf(doc).clicks) expect(step!.seg).toBeUndefined()
  })

  it('a turned text moves its letters along the slide, and warped text plays whole', async () => {
    const straight = (await importPptx(await deck([{ effect: 'whip' }]))).doc
    const turned = (await importPptx(await deck([{ effect: 'whip' }], label({ rotation: 90 })))).doc
    const [a, b] = [letters(straight, 200)[0]!, letters(turned, 200)[0]!]
    expect(Math.hypot(a.x!, a.y!)).toBeGreaterThan(5)
    expect(b.x!).toBeCloseTo(a.y!, 0)
    expect(b.y!).toBeCloseTo(-a.x!, 0)
    const text = straight.pages[0]!.elements[0]!
    if (text.type === 'text') text.warp = { preset: 'arch', amount: 50 } as never
    const step = timelineOf(straight).clicks[0]![0]!
    expect(step.seg).toBeUndefined()
    expect(step.kf?.length).toBeGreaterThan(2)
    expect(step.duration).toBe(500)
  })

  it('a text style on a shape without text, on a group and on a paragraph', async () => {
    const shape = createShape({ shapeId: 'rect', x: 96, y: 108, width: 192, height: 108 })
    const bare = await importPptx(await deck([{ effect: 'underline' }], shape))
    expect(listed(bare.report)).toBe(1)
    expect(timelineOf(bare.doc).clicks[0]![0]!.seg).toBeUndefined()
    const lines = await importPptx(
      await deck([{ effect: 'underline', paragraph: 1 }], label({ text: 'One\nThree' })),
    )
    expect(listed(lines.report)).toBe(1)
    const step = timelineOf(lines.doc).clicks[0]![0]!
    expect([step.paragraph, step.seg?.n, step.seg?.i]).toEqual([1, 5, true])
  })

  it('a preset of letters is saved as the file had it', async () => {
    for (const effect of ['drop', 'growWithColor', 'boldReveal', 'underline'] as const) {
      const bytes = await deck([{ effect }])
      const again = (await exportPptx((await importPptx(bytes)).doc)).bytes
      expect(program(again), effect).toEqual(program(bytes))
    }
  })
})
