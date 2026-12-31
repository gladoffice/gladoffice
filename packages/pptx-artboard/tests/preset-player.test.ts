// SPDX-License-Identifier: Apache-2.0
// PowerPoint's own frames of its presets (docs/spec/pptx-mapping.md, Animation presets): the
// time nodes the .pptx has against what the page's timeline shows.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadPresetPlayer } from '@gladoffice/artboard/animation/preset-player'
import { reduceTimeline } from '@gladoffice/artboard/animation/reduce'
import { previewTimeline, type Timeline } from '@gladoffice/artboard/animation/timeline'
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
import { ungroupInPlace } from '@gladoffice/artboard/utils/ungroup'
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
    expect(loadPresetPlayer((await one({ effect: 'fade' })).pages)).toBeUndefined()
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
        expect(report.items.filter((i) => i.code === 'animation.effect')).toEqual([])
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

    /** whether a point of the shape's own box (%) is seen, by winding as the renderers fill */
    const seen = (polygon: number[], x: number, y: number) => {
      let winding = 0
      for (let i = 0; i < polygon.length; i += 2) {
        const [x0, y0] = [polygon[i]!, polygon[i + 1]!]
        const j = (i + 2) % polygon.length
        const [x1, y1] = [polygon[j]!, polygon[j + 1]!]
        const side = (x1 - x0) * (y - y0) - (x - x0) * (y1 - y0)
        if (y0 <= y && y1 > y && side > 0) winding++
        if (y0 > y && y1 <= y && side < 0) winding--
      }
      return winding !== 0
    }
    const GRID = Array.from({ length: 41 * 41 }, (_, i) => [
      ((i % 41) + 0.37) * 2.43,
      (Math.floor(i / 41) + 0.41) * 2.43,
    ])
    const stateOf = (doc: ArtboardDocument, i: number, share: number, timeline: Timeline) => {
      const { duration } = timeline.clicks[i]![0]!
      const clicks = timeline.clicks.map((_, k) => (k < i ? -1e6 : k === i ? 0 : 1e9))
      const at = sampleTimeline(timeline, share * duration, { clicks })
      return at.get(doc.pages[0]!.elements[i]!.id)!
    }
    const shownState = (doc: ArtboardDocument, ms: number) =>
      stateOf(doc, 0, ms / 500, timelineOf(doc))
    const shares = async (effects: Effect[]) => {
      const { doc, report } = await importPptx(await deck(effects))
      const timeline = timelineOf(doc)
      return {
        report,
        at: (i: number, share: number) => {
          const st = stateOf(doc, i, share, timeline)
          return GRID.map(([x, y]) => st.visible && (!st.polygon || seen(st.polygon, x!, y!)))
        },
        state: (i: number, share: number) => stateOf(doc, i, share, timeline),
      }
    }
    const part = (list: boolean[]) => list.filter(Boolean).length / list.length

    /** the presets that uncover their shape, each with its options */
    const reveals: Effect[] = ANIM_PRESET_KINDS.flatMap((effect): Effect[] => {
      const def = animPresetOf(effect)!
      if (!/ filter="(?!fade|image)/.test(def.body) || /^(?:splitIn|wheel)$/.test(effect)) return []
      const ids = def.id === 6 ? [4, 6, 8, 13] : [def.id]
      const variants = ids.flatMap((id) => animVariantsById(def.cls, id))
      // opening out, a Shape entrance is an effect of its own here
      if (effect === 'shapeIn')
        return [undefined, ...variants.map((v) => v.variant)]
          .filter((variant) => !variant?.startsWith('out'))
          .map((variant) => ({ effect, ...(variant && { variant }) }))
      return [
        { effect },
        ...variants.flatMap((v) => (v.kind === effect ? [{ effect, variant: v.variant }] : [])),
      ]
    })

    it('every preset with a reveal filter uncovers its shape from nothing to all, or back', async () => {
      const { at, report } = await shares(reveals)
      expect(new Set(reveals.map((r) => r.effect)).size).toBe(19)
      expect(report.items.filter((i) => i.code === 'animation.effect')).toEqual([])
      reveals.forEach(({ effect, variant }, i) => {
        const name = [effect, variant].join(' ')
        const out = animPresetOf(effect)!.cls === 'exit'
        const parts = [0.001, 0.25, 0.5, 0.75, 0.999].map((s) => part(at(i, s)))
        if (out) parts.reverse()
        // one step of Dissolve is a twelfth, of squares strewn by the document's own seed
        expect(parts[0], name).toBeLessThan(0.15)
        expect(parts.at(-1), name).toBeGreaterThan(0.85)
        if (effect !== 'bounceOut' && !effect.startsWith('peek'))
          for (let k = 1; k < parts.length; k++)
            expect(parts[k], `${name} ${k}`).toBeGreaterThan(parts[k - 1]!)
        expect(part(at(i, 1.1)), name).toBe(out ? 0 : 1)
      })
    })

    it('what an exit hides is what the entrance of the same filter has shown', async () => {
      const pairs: [Effect, Effect][] = [
        [{ effect: 'blinds' }, { effect: 'blindsOut' }],
        [{ effect: 'checkerboard' }, { effect: 'checkerboardOut' }],
        [{ effect: 'strips' }, { effect: 'stripsOut' }],
        [{ effect: 'wedge' }, { effect: 'wedgeOut' }],
        [{ effect: 'shapeIn' }, { effect: 'shapeOut', variant: 'in' }],
        [
          { effect: 'shapeIn', variant: 'in+plus' },
          { effect: 'shapeOut', variant: 'in+plus' },
        ],
      ]
      const { at } = await shares(pairs.flat())
      pairs.forEach(([{ effect }], i) => {
        for (const share of [0.2, 0.5, 0.8]) {
          const [came, left] = [at(2 * i, share), at(2 * i + 1, share)]
          const same = came.filter((v, k) => v === left[k]).length
          expect(same / came.length, `${effect} ${share}`).toBeLessThan(0.02)
        }
      })
    })

    it('Blinds, Checkerboard, Strips, Shape and Wedge show what their filters name', async () => {
      const { state } = await shares([
        { effect: 'blinds' },
        { effect: 'blinds', variant: 'vertical' },
        { effect: 'checkerboard' },
        { effect: 'strips' },
        { effect: 'shapeIn' },
        { effect: 'shapeIn', variant: 'in+box' },
        { effect: 'wedge' },
      ])
      const at = (i: number, x: number, y: number, share = 0.5) =>
        seen(state(i, share).polygon!, x, y)
      // each of six bands from its top, or its left, down to half
      expect([at(0, 50, 4), at(0, 50, 12), at(0, 50, 20)]).toEqual([true, false, true])
      expect([at(1, 4, 50), at(1, 12, 50), at(1, 20, 50)]).toEqual([true, false, true])
      // every other square, and in the next row the ones between
      expect([at(2, 6, 8), at(2, 19, 8), at(2, 6, 25), at(2, 19, 25)]).toEqual([
        ...[true, false],
        ...[false, true],
      ])
      // down to the left: the top right corner first, the bottom left last
      expect([at(3, 95, 3), at(3, 5, 97)]).toEqual([true, false])
      expect([at(3, 95, 3, 0.1), at(3, 5, 3, 0.1), at(3, 95, 97, 0.4)]).toEqual([
        true,
        false,
        false,
      ])
      // inwards: the edges before the middle
      expect([at(4, 2, 50), at(4, 50, 50)]).toEqual([true, false])
      expect([at(5, 20, 50), at(5, 30, 50), at(5, 50, 80)]).toEqual([true, false, true])
      // both ways from twelve o'clock
      expect([at(6, 60, 10), at(6, 40, 10), at(6, 60, 90), at(6, 40, 90)]).toEqual([
        ...[true, true],
        ...[false, false],
      ])
    })

    it('a direction changed here plays, and is saved, as the option that names it', async () => {
      const { doc } = await importPptx(await deck([{ effect: 'blinds' }]))
      const [el] = doc.pages[0]!.elements
      el!.animation = { ...el!.animation!, params: { axis: 'vertical' } }
      const { polygon } = shownState(doc, 250)
      expect([seen(polygon!, 4, 50), seen(polygon!, 12, 50)]).toEqual([true, false])
    })

    it('Peek In slides its shape up behind the edge of where it stands', async () => {
      const { state } = await shares([{ effect: 'peekIn' }])
      const { y, polygon } = state(0, 0.5)
      // #ppt_y+#ppt_h*1.125, half way
      expect(y).toBeCloseTo(0.5625 * 108, 1)
      // the shape's top is there, what is below the edge is not
      expect(seen(polygon!, 50, 2)).toBe(true)
      expect(seen(polygon!, 50, 42)).toBe(true)
      expect(seen(polygon!, 50, 46)).toBe(false)
    })

    const recoloured = async (effect: Effect, ms: number, el = {}) => {
      const { doc, report } = await importPptx(await deck([effect]))
      doc.theme!.colors.accent2 = '#e97132'
      Object.assign(
        doc.pages[0]!.elements[0]!,
        { fill: '#204060', stroke: '#336633', strokeWidth: 2 },
        el,
      )
      const listed = report.items.filter((i) => i.code === 'animation.effect').length
      const { fc, sc, scale } = shownState(
        doc,
        (ms / 2000) * 500 * (2000 / animPresetOf(effect.effect)!.dur),
      )
      return { fc: fc?.map(Math.round), sc: sc?.map(Math.round), scale, listed }
    }

    it('a colour preset takes the deck’s own theme colour, mixed in RGB, and keeps it', async () => {
      // #204060 to #e97132
      const half = await recoloured({ effect: 'fillColor' }, 1000)
      expect(half.fc).toEqual([133, 89, 73, 1])
      expect(half.sc).toBeUndefined()
      expect((await recoloured({ effect: 'fillColor' }, 9000)).fc).toEqual([233, 113, 50, 1])
      // there and back
      const pulse = await recoloured({ effect: 'colorPulse' }, 125)
      expect(pulse.fc).toEqual([144, 160, 176, 1])
      expect((await recoloured({ effect: 'colorPulse' }, 9000)).fc).toBeUndefined()
      // at once
      expect((await recoloured({ effect: 'brushColor' }, 1)).fc).toEqual([233, 113, 50, 1])
    })

    it('Complementary Color and Darken turn and move the shape’s own colours in HSL', async () => {
      // blue 210° and green 120°, a third of the wheel on
      const turned = await recoloured({ effect: 'complementaryColor' }, 9000)
      expect(turned.fc).toEqual([96, 32, 64, 1])
      expect(turned.sc).toEqual([51, 51, 102, 1])
      // 25.098 % less light, 12.549 % less saturation: #336633 is 30 % light, 33.3 % saturated
      const { sc } = await recoloured({ effect: 'darken' }, 9000)
      expect(sc).toEqual([10, 15, 10, 1])
    })

    it('a shape with text and a text box change the colours they have', async () => {
      const doc = await one({ effect: 'objectColor' })
      const page = doc.pages[0]!
      const { animation, ...shape } = page.elements[0]!
      const label = createText({
        id: 'label',
        text: 'Hello',
        color: '#ffffff',
        x: 0,
        y: 0,
        width: 90,
      })
      page.elements = [
        {
          ...createShape({ shapeId: 'rect', ...SHAPE }),
          ...({
            type: 'group',
            animation,
            children: [{ ...shape, fill: '#204060' }, label],
          } as object),
        },
      ]
      const at = sampleTimeline(timelineOf(doc), 9000, { clicks: [0] })
      const accent = [...(at.get(shape.id)!.fc ?? [])]
      expect(accent).toHaveLength(4)
      expect(at.get('label')!.fc).toEqual(accent)
      expect(at.get(page.elements[0]!.id)?.scale ?? 1).toBe(1)
    })

    it('without the colour it changes, or with another than the gallery’s, the nearest effect plays', async () => {
      const plain = await recoloured({ effect: 'fillColor' }, 1000, { fill: 'none' })
      expect(plain.fc).toBeUndefined()
      expect(plain.scale).not.toBe(1)
      const { doc } = await importPptx(await deck([{ effect: 'fillColor' }]))
      const own = doc.pages[0]!.elements[0]!.animation!
      own.pptxPreset += '#1-a'
      expect(timelineOf(doc).clicks[0]![0]!.paint).toBeUndefined()
    })

    it('ungrouped, every child takes the colour preset, whether the player has loaded or not', async () => {
      const doc = await one({ effect: 'objectColor' })
      const page = doc.pages[0]!
      const { animation, ...shape } = page.elements[0]!
      const inner = { ...shape, id: 'inner', type: 'group', children: [{ ...shape, id: 'deep' }] }
      page.elements = [
        { ...shape, id: 'g', type: 'group', animation, children: [shape, inner] },
      ] as never
      ungroupInPlace(doc, page, ['g'])
      expect(page.elements.map((el) => el.animation?.pptxPreset)).toEqual([
        animation!.pptxPreset,
        animation!.pptxPreset,
      ])
    })

    it('an exit waiting for its turn leaves the entrance before it alone', async () => {
      const doc = await one({ effect: 'blinds' })
      const el = doc.pages[0]!.elements[0]!
      const out = (await one({ effect: 'shapeOut' })).pages[0]!.elements[0]!.animation!
      // After Previous, in the same click
      el.animations = [{ ...out, order: el.animation!.order, delay: el.animation!.duration }]
      const { polygon } = shownState(doc, 250)
      expect([seen(polygon!, 50, 4), seen(polygon!, 50, 12)]).toEqual([true, false])
    })

    it('a colour preset on a paragraph, and a reveal of a flat line, play as their nearest', async () => {
      const text = await one({ effect: 'fontColor' })
      text.pages[0]!.elements = [
        createText({
          ...{ id: 't', text: 'One\nTwo', color: '#204060', x: 0, y: 0, width: 90 },
          animation: { ...text.pages[0]!.elements[0]!.animation!, params: { paragraph: 1 } },
        }),
      ]
      expect(Object.keys(timelineOf(text).clicks[0]![0]!.kf![1]!)).toContain('scale')

      const flat = await one({ effect: 'blinds', variant: 'vertical' })
      flat.pages[0]!.elements[0]!.height = 0
      expect(JSON.stringify(timelineOf(flat).clicks[0]![0]!.kf)).not.toMatch(/null/)
    })

    it('Peek slides a turned shape along its own sides, behind its own edge', async () => {
      const { x, y, polygon } = shownState(await one({ effect: 'peekIn' }, 90), 250)
      // its bottom faces left
      expect([x, y].map((v) => Math.round(v ?? 0))).toEqual([-61, 0])
      expect([seen(polygon!, 50, 42), seen(polygon!, 50, 46)]).toEqual([true, false])
    })

    it('a square Dissolve has shown stays', async () => {
      const doc = await one({ effect: 'dissolveIn' })
      // two of its steps have as many corners with this seed
      doc.motion = { ...doc.motion, seed: 'demo' }
      doc.pages[0]!.elements[0]!.id = 'shape11'
      const timeline = timelineOf(doc)
      let before: boolean[] = []
      for (let ms = 0; ms <= 500; ms += 4) {
        const { polygon } = stateOf(doc, 0, ms / 500, timeline)
        const now = GRID.map(([x, y]) => !polygon || seen(polygon, x!, y!))
        expect(
          before.some((v, i) => v && !now[i]),
          `${ms} ms`,
        ).toBe(false)
        before = now
      }
    })

    it('a theme that cannot be read lists the presets that name its colours', async () => {
      const files = unzipSync(await deck([{ effect: 'fillColor' }, { effect: 'darken' }]))
      for (const [name, data] of Object.entries(files))
        if (/^ppt\/theme\/theme\d+\.xml$/.test(name))
          files[name] = strToU8(
            strFromU8(data).replace(
              /<a:hlink>[\s\S]*?<\/a:hlink>/,
              '<a:hlink><a:prstClr val="blue"/></a:hlink>',
            ),
          )
      const { doc, report } = await importPptx(zipSync(files))
      expect(doc.theme).toBeUndefined()
      expect(report.items.find((i) => i.code === 'animation.effect')?.count).toBe(1)
    })

    it('Transparency plays and saves the amount of the file', async () => {
      const bytes = await deck([{ effect: 'transparency', variant: '75' }])
      const { doc, report } = await importPptx(bytes)
      expect(report.items.filter((i) => i.code === 'animation.effect')).toEqual([])
      expect(shown(doc, 5000).opacity).toBeCloseTo(0.25)
      expect(pars((await exportPptx(doc)).bytes)[0]).toContain('<p:strVal val="0.25"/>')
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

    it('a text box plays an effect without a wait whole, and is listed as PowerPoint may play its letters', async () => {
      const made = createDocument(PAGE)
      const text = createText({ text: 'Hello', x: 0, y: 0, width: 400 })
      made.pages[0]!.elements = [text]
      const opened = await openPptx((await exportPptx(made)).bytes)
      const slide = opened.deck.slides[0]!
      const spid = elementSpid(slide.elements[0]!)!
      setSlideAnimations(slide, [
        { spid, effect: 'swivel', trigger: 'onClick', durationMs: 500, delayMs: 0 },
      ])
      const { doc, report } = await importPptx(await savePptx(opened))
      expect(report.items.find((i) => i.code === 'animation.effect')?.count).toBe(1)
      expect(timelineOf(doc).clicks[0]![0]!.seg).toBeUndefined()
      expect(shown(doc, 60).w).toBeLessThan(0.99)
    })
  })
})
