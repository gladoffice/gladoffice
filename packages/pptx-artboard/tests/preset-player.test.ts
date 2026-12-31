// SPDX-License-Identifier: Apache-2.0
// PowerPoint's own frames of its presets (docs/spec/pptx-mapping.md, Animation presets): the
// time nodes the .pptx has against what the page's timeline shows.
import { strFromU8, unzipSync } from 'fflate'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadPresetPlayer } from '@gladoffice/artboard/animation/preset-player'
import { reduceTimeline } from '@gladoffice/artboard/animation/reduce'
import { previewTimeline } from '@gladoffice/artboard/animation/timeline'
import { sampleTimeline } from '@gladoffice/artboard/animation/sample'
import { registerArtboardCapabilities } from '@gladoffice/artboard/capabilities'
import {
  buildTimeline,
  createDocument,
  createShape,
  createText,
  pageContext,
  type ArtboardDocument,
} from '@gladoffice/artboard/model'
import {
  elementSpid,
  openPptx,
  savePptx,
  setSlideAnimations,
  type SlideAnimation,
} from '@gladoffice/pptx-engine'
import { animFrameAt, parProgram } from '@gladoffice/pptx-engine/anim-behaviors'
import {
  ANIM_PRESET_KINDS,
  animPresetOf,
  animVariantsById,
} from '@gladoffice/pptx-engine/anim-presets'
import { exportPptx, importPptx } from '../src/index'

type Effect = Partial<SlideAnimation> & Pick<SlideAnimation, 'effect'>

const PAGE = { width: 960, height: 540 }
const SHAPE = { x: 96, y: 108, width: 192, height: 108 }
const BOX = { x: 0.2, y: 0.3, w: 0.2, h: 0.2 }

async function deck(effects: Effect[], rotation = 0) {
  const doc = createDocument(PAGE)
  doc.pages[0]!.elements = effects.map(() => createShape({ shapeId: 'rect', ...SHAPE, rotation }))
  const opened = await openPptx((await exportPptx(doc)).bytes)
  const slide = opened.deck.slides[0]!
  setSlideAnimations(
    slide,
    effects.map((a, i) => ({
      spid: elementSpid(slide.elements[i]!)!,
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

/** what the page shows of its element `i`, `ms` into that element's click */
function shown(doc: ArtboardDocument, ms: number, i = 0, timeline = timelineOf(doc)) {
  const page = doc.pages[0]!
  const clicks = timeline.clicks.map((_, k) => (k < i ? -1e6 : k === i ? 0 : 1e9))
  const st = sampleTimeline(timeline, ms, { clicks }).get(page.elements[i]!.id)!
  const [w, h] = st.wh ?? [st.scale ?? 1, st.scale ?? 1]
  return {
    x: st.x ?? 0,
    y: st.y ?? 0,
    w,
    h,
    turn: st.rotate ?? 0,
    opacity: st.visible ? (st.opacity ?? 1) : 0,
  }
}

const one = async (effect: Effect, rotation?: number) =>
  (await importPptx(await deck([effect], rotation))).doc

/** each effect's own <p:par> in the slide */
const pars = (bytes: Uint8Array) =>
  strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!).match(
    /<p:par><p:cTn [^>]*presetID=(?:(?!<p:par>)[\s\S])*?<\/p:par>/g,
  )!

/** Zoom with an option of its own, as In Slightly and From Screen Center */
const zooms = (['entr', 'exit'] as const).flatMap((cls) =>
  animVariantsById(cls, 23).map((v) => ({
    effect: v.kind as SlideAnimation['effect'],
    variant: v.variant,
  })),
)

/** the presets that only move, scale, turn and fade: by their time nodes, not by a list */
const moving = ANIM_PRESET_KINDS.filter(
  (kind) =>
    !/ filter="(?!fade|image)|animClr|[cC]olor|style\.(?:font|text)/.test(
      animPresetOf(kind)!.body,
    ) && kind !== 'shrinkTurn',
)

describe('the player of PowerPoint presets (docs/spec/pptx-mapping.md, Animation presets)', () => {
  it('before the player has loaded, and in a deck without such a preset, the nearest effect plays', async () => {
    const doc = await one({ effect: 'ascend' })
    const before = timelineOf(doc).clicks[0]![0]!
    expect(before.kf![0]!.y).not.toBeCloseTo(54)
    expect(loadPresetPlayer((await one({ effect: 'blinds' })).pages)).toBeUndefined()
    registerArtboardCapabilities({ pptxPlayer: () => Promise.reject(new TypeError('offline')) })
    await loadPresetPlayer(doc.pages)
    expect(timelineOf(doc).clicks[0]![0]!.kf).toEqual(before.kf)
  })

  describe('loaded', () => {
    beforeAll(async () => {
      registerArtboardCapabilities({ pptxPlayer: () => import('../src/preset-player') })
      await loadPresetPlayer((await one({ effect: 'ascend' })).pages)
    })

    it.each([undefined, 1300])(
      'every preset that moves, scales, turns and fades plays the time nodes of the file (%s ms)',
      async (durationMs) => {
        expect(moving.length).toBe(45)
        expect(zooms.length).toBeGreaterThan(5)
        const all: Effect[] = [...moving.map((effect) => ({ effect })), ...zooms]
        const bytes = await deck(all.map((a) => ({ ...a, ...(durationMs && { durationMs }) })))
        const { doc, report } = await importPptx(bytes)
        // Transparency's amount is not read: it plays as 50 %
        expect(report.items.filter((i) => i.code === 'animation.effect')).toEqual([
          { code: 'animation.effect', severity: 'approx', slide: 0, count: 1 },
        ])
        const timeline = timelineOf(doc)
        pars(bytes).forEach((par, i) => {
          const program = parProgram(par)!
          const name = [all[i]!.effect, all[i]!.variant].join(' ')
          expect(program, name).toBeTruthy()
          for (const share of [0, 0.03, 0.21, 0.4, 0.55, 0.77, 0.93, 1.2]) {
            const ms = share * program.durMs
            const f = animFrameAt(program, ms, BOX)
            const now = shown(doc, ms, i, timeline)
            const at = `${name} at ${ms} ms`
            const opacity = f.visible === false ? 0 : f.opacity
            expect(Math.abs(now.opacity - opacity), `opacity of ${at}`).toBeLessThan(0.01)
            if (!opacity) continue
            expect(Math.abs(now.x - f.dx * PAGE.width), `x of ${at}`).toBeLessThan(0.5)
            expect(Math.abs(now.y - f.dy * PAGE.height), `y of ${at}`).toBeLessThan(0.5)
            expect(Math.abs(now.w - f.scaleX), `width of ${at}`).toBeLessThan(0.01)
            expect(Math.abs(now.h - f.scaleY), `height of ${at}`).toBeLessThan(0.01)
            expect(Math.abs(now.turn - f.rotationDeg), `turn of ${at}`).toBeLessThan(0.5)
          }
        })
      },
    )

    // by hand from the formulas in the file, not through the engine's reading of them
    it('Ascend, Grow & Turn, Basic Swivel and Blink are where their formulas say', async () => {
      const ascend = await one({ effect: 'ascend' })
      // #ppt_y+.1 to #ppt_y in a second, faded in
      expect(shown(ascend, 250)).toMatchObject({ x: 0, w: 1 })
      expect(shown(ascend, 250).y).toBeCloseTo(40.5, 1)
      expect(shown(ascend, 250).opacity).toBeCloseTo(0.25, 2)
      const grow = shown(await one({ effect: 'growTurn' }), 500)
      expect([grow.w, grow.h, grow.turn].map((n) => Math.round(n * 100) / 100)).toEqual([
        0.5, 0.5, 45,
      ])
      // #ppt_w*sin(2.5*pi*$): whole at a fifth, edge on at two, mirrored at three
      const swivel = await one({ effect: 'basicSwivel' })
      expect(shown(swivel, 1000).w).toBeCloseTo(1, 2)
      expect(shown(swivel, 2000).w).toBeCloseTo(0, 2)
      expect(shown(swivel, 3000).w).toBeCloseTo(-1, 2)
      const blink = await one({ effect: 'blink' })
      expect([0, 499, 501, 1100].map((ms) => shown(blink, ms).opacity)).toEqual([0, 0, 1, 1])
    })

    it('a shape stays where its effect leaves it: Credits above the slide, Transparency half seen', async () => {
      expect(shown(await one({ effect: 'credits' }), 20_000).y).toBeCloseTo(-540)
      expect(shown(await one({ effect: 'transparency' }), 5000).opacity).toBeCloseTo(0.5)
      expect(shown(await one({ effect: 'ascend' }), 5000)).toMatchObject({ y: 0, opacity: 1 })
      expect(shown(await one({ effect: 'ascendOut' }), 5000).opacity).toBe(0)
    })

    it('Spiral In starts at the corner of the slide wherever the shape stands, in a group too', async () => {
      const doc = await one({ effect: 'spiralIn' })
      const from = shown(doc, 0)
      // the first frame of the formula: the shape's centre less itself, and the slide's foot
      expect([from.x, from.y]).toEqual([expect.closeTo(-192, 0), expect.closeTo(378, 0)])
      const page = doc.pages[0]!
      const own = { ...page.elements[0]!, x: SHAPE.x - 40, y: SHAPE.y - 30 }
      page.elements = [
        {
          ...createShape({ shapeId: 'rect', x: 40, y: 30, width: 600, height: 400 }),
          ...({ type: 'group', children: [own] } as object),
        },
      ]
      const child = timelineOf(doc).clicks[0]![0]!.kf![0]!
      expect([child.x, child.y]).toEqual([expect.closeTo(-192, 0), expect.closeTo(378, 0)])
    })

    it('in a turned group a shape travels along the slide, not along the group', async () => {
      const doc = await one({ effect: 'ascend' })
      const page = doc.pages[0]!
      const own = { ...page.elements[0]!, x: 0, y: 0 }
      const group = {
        ...createShape({ shapeId: 'rect', x: 40, y: 30, width: 600, height: 400, rotation: 90 }),
        ...({ type: 'group', children: [own] } as object),
      }
      page.elements = [group]
      const child = timelineOf(doc).clicks[0]![0]!.kf![0]!
      // 54 px down the slide is 54 px along the x of a group turned a quarter
      expect([child.x, child.y]).toEqual([expect.closeTo(54), expect.closeTo(0)])
      const preview = previewTimeline(page, [own.id], own.animation!, pageContext(doc, page))
      expect(preview.auto[0]!.kf).toEqual(timelineOf(doc).clicks[0]![0]!.kf)
    })

    it('an emphasis waiting for its turn leaves the effect before it alone', async () => {
      const opened = await openPptx(await deck([{ effect: 'ascend' }]))
      const slide = opened.deck.slides[0]!
      const spid = elementSpid(slide.elements[0]!)!
      setSlideAnimations(slide, [
        { spid, effect: 'ascend', trigger: 'onClick', durationMs: 1000, delayMs: 0 },
        { spid, effect: 'blink', trigger: 'afterPrev', durationMs: 1000, delayMs: 0 },
      ])
      const { doc } = await importPptx(await savePptx(opened))
      expect(shown(doc, 250).opacity).toBeCloseTo(0.25, 2)
      expect(shown(doc, 1200).opacity).toBe(0)
      expect(shown(doc, 1700).opacity).toBe(1)
    })

    it('a turned shape stretches along its own sides', async () => {
      const doc = await one({ effect: 'stretch' }, 30)
      const [step] = timelineOf(doc).clicks[0]!
      expect(step!.kf![0]).toMatchObject({ wh: [0, 1] })
      expect(step!.kf!.length).toBeLessThan(4)
    })

    it('an effect changed here, or given an easing or a loop, plays as its own', async () => {
      const doc = await one({ effect: 'ascend' })
      const own = doc.pages[0]!.elements[0]!.animation!
      const preset = timelineOf(doc).clicks[0]![0]!.kf
      const { pptxPreset: _, ...bare } = own
      for (const change of [
        { effect: 'zoom' as const },
        { params: { distance: 7 } },
        { easing: 'back(2)' as const },
      ]) {
        const plays = (animation: typeof own) => {
          doc.pages[0]!.elements[0]!.animation = animation
          return timelineOf(doc).clicks[0]![0]!.kf
        }
        expect(plays({ ...own, ...change })).toEqual(plays({ ...bare, ...change }))
        expect(plays({ ...own, ...change })).not.toEqual(preset)
      }
    })

    it('less motion makes an entrance a fade, leaves an emphasis out and keeps what stays', async () => {
      const reduced = async (effect: SlideAnimation['effect']) =>
        reduceTimeline(timelineOf(await one({ effect })), 'reduced').clicks[0]![0]!
      expect(await reduced('ascend')).toMatchObject({
        duration: 200,
        kf: [
          { o: 0, opacity: 0 },
          { o: 1, opacity: 1 },
        ],
      })
      expect((await reduced('wave')).kf).toBeUndefined()
      expect((await reduced('transparency')).kf!.at(-1)!.opacity).toBeCloseTo(0.5)
    })

    it('a text box plays whole, and is listed as PowerPoint may play its letters', async () => {
      const made = createDocument(PAGE)
      const text = createText({ text: 'Hello', x: 0, y: 0, width: 400 })
      made.pages[0]!.elements = [text]
      const opened = await openPptx((await exportPptx(made)).bytes)
      const slide = opened.deck.slides[0]!
      const spid = elementSpid(slide.elements[0]!)!
      setSlideAnimations(slide, [
        { spid, effect: 'whip', trigger: 'onClick', durationMs: 500, delayMs: 0 },
      ])
      const { doc, report } = await importPptx(await savePptx(opened))
      expect(report.items.find((i) => i.code === 'animation.effect')?.count).toBe(1)
      expect(shown(doc, 250).x).toBeCloseTo(96, 0)
    })
  })
})
