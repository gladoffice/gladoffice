// SPDX-License-Identifier: MIT
/**
 * Auto-animate v2 on real templates (docs/spec/motion.md, 7 and 8): the ten storyboards
 * as golden plans, the tool's writer, the gates and the parallax share. Golden plans are
 * planned as if every effect existed (`everyEffect`), so they do not change as effects
 * land; what is written today is checked for its fallbacks only.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  applyPlan,
  choreograph,
  everyEffect,
  isRegistered,
  type ChoreoInput,
  type ChoreoPlan,
} from '@gladoffice/artboard/animation/choreograph'
import { PARALLAX_MIN_RATE, parallaxRates } from '@gladoffice/artboard/animation/parallax-rate.mjs'
import { buildTimeline } from '@gladoffice/artboard/animation/timeline'
import type { CanvasElement, ElementAnimation, Page } from '@gladoffice/artboard/types'
import {
  loadMotionContext,
  parallaxSet,
  planTemplateV2,
  writePlanV2,
} from '../tools/auto-animate-core.mjs'

const dir = join(import.meta.dirname, '..', 'templates')
/**
 * old video templates retired from the library (template-semantics.md, Design templates from
 * video templates), kept here as fixtures for the tests that exercised their motion
 */
const retired = join(import.meta.dirname, 'fixtures', 'retired-video')
const RETIRED = new Set(['video-jeju-room-study-video-boards-g4419', 'mobile-video-epure-garden-drop-g7064', 'story-puppy-first-year-tl020'])
const read = (id: string) =>
  readFileSync(join(RETIRED.has(id) ? retired : dir, `${id}.json`), 'utf8')
const load = (id: string): ChoreoInput => JSON.parse(read(id))
const ctx = loadMotionContext()
const later = { ...ctx, registered: everyEffect }

/** each page's steps by start time: `ms id effect duration` (click steps marked); a synced
 * step (a route's node, a figure's bar) starts where the page's timeline puts it */
function steps(plan: ChoreoPlan, index: number, t: ChoreoInput) {
  const pg = plan.pages[index]!
  const list = [...pg.elements.entries()].flatMap(([id, fx]) => fx.map((a) => ({ id, a })))
  const auto = list.filter((x) => x.a.trigger === 'auto').sort((x, y) => x.a.order - y.a.order)
  let at = 0
  const out = new Map<string, { at: number; a: ElementAnimation }>()
  for (const x of auto) {
    at += x.a.delay
    out.set(x.id, { at, a: x.a })
  }
  if (auto.some((x) => x.a.sync !== undefined)) {
    const page = applyPlan(t, plan).pages[index]!
    let t0 = 0
    const played = new Map<string, number>()
    for (const s of buildTimeline(page, {
      width: t.width ?? 1920,
      height: t.height ?? 1080,
      seed: '',
    }).auto)
      if (!played.has(s.id)) played.set(s.id, (t0 += s.delay))
      else t0 += s.delay
    for (const x of auto)
      if (x.a.sync !== undefined && played.has(x.id))
        out.set(x.id, { at: played.get(x.id)!, a: x.a })
    // by start time, as the page plays
    const sorted = [...out.entries()].sort(([, p], [, q]) => p.at - q.at)
    out.clear()
    for (const [id, v] of sorted) out.set(id, v)
  }
  return { out, all: list, end: Math.max(0, ...[...out.values()].map((s) => s.at + s.a.duration)) }
}
/** a page's time: the plan's, else the page's own (kept) */
const timeOf = (plan: ChoreoPlan, t: ChoreoInput, i: number) =>
  plan.pages[i]!.advanceAfter ?? t.pages[i]!.advanceAfter
/** a plan in a few readable lines, for the golden snapshots: what the page plays (the
 * plan's transition and time, else the page's own), the same before and after a write */
function summary(plan: ChoreoPlan, t: ChoreoInput): string[] {
  const lines = [`${plan.family.family} ${plan.level} ${JSON.stringify(plan.palette)}`]
  for (const pg of plan.pages) {
    lines.push(
      `p${pg.index} ${pg.content} hero=${pg.hero ?? '-'}${pg.signature ? ' S' : ''} transition=${(pg.transition === undefined ? t.pages[pg.index]!.transition : pg.transition)?.effect ?? '-'} camera=${(pg.camera === undefined ? t.pages[pg.index]!.camera : pg.camera)?.move ?? '-'} time=${timeOf(plan, t, pg.index) ?? '-'}`,
    )
    const { out, all } = steps(plan, pg.index, t)
    for (const [id, s] of out)
      lines.push(
        `  ${s.at} ${id} ${s.a.effect} ${s.a.duration}${s.a.params ? ` ${JSON.stringify(s.a.params)}` : ''}`,
      )
    for (const x of all.filter((y) => y.a.trigger !== 'auto'))
      lines.push(`  ${x.a.trigger}#${x.a.order} ${x.id} ${x.a.effect} ${x.a.duration}`)
  }
  return lines
}
const effectOf = (plan: ChoreoPlan, index: number, id: string, k = 0) =>
  plan.pages[index]!.elements.get(id)?.[k]
/** every effect written today is registered, and differs from the plan only by a fallback */
function writesOnlyRegistered(t: ChoreoInput) {
  const now = choreograph(t, ctx)
  for (const pg of now.pages) {
    for (const list of pg.elements.values())
      for (const a of list) expect(isRegistered(a.effect, 'element'), a.effect).toBe(true)
    if (pg.transition) expect(isRegistered(pg.transition.effect, 'transition')).toBe(true)
    if (pg.camera) expect(isRegistered(pg.camera.move, 'camera')).toBe(true)
  }
  return now
}

describe('auto-animate v2 storyboards (docs/spec/motion.md, 8)', () => {
  it('8.1 woodcut export deck: ink roll, press, the deck alternates sides, one stamp', () => {
    const t = load('presentation-local1000-ethiopian-coffee-ceremony-buna-export-g20368')
    const plan = choreograph(t, later)
    expect(plan.family.family).toBe('relief-print')
    expect(plan.palette).toMatchObject({ S: 'ink-roll', P: 'ink-roll', X: 'press', X2: 'push' })
    expect(plan.pages.map((p) => p.content)).toEqual([
      'cover',
      'stats',
      'picture',
      'content',
      'picture',
      'stats',
      'closing',
    ])
    expect(plan.pages[0]!.transition).toEqual({ effect: 'fade', duration: 900 })
    // v3 (7.11): the deck walks relief print's rotation; the closing page presses
    const turns = plan.pages.slice(1).map((p) => String(p.transition?.effect))
    for (const e of turns) expect(['press', 'push', 'plate-slide', 'morph']).toContain(e)
    for (let i = 1; i < turns.length; i++) expect(turns[i]).not.toBe(turns[i - 1])
    expect(plan.pages[6]!.transition?.effect).toBe('press')
    // p1: the woodcut inks first (2 passes, a scene), the eyebrow at its first third
    const p1 = steps(plan, 0, t).out
    expect(effectOf(plan, 0, 'art-0')).toMatchObject({
      effect: 'ink-roll',
      duration: 1800,
      params: { passes: 2 },
    })
    expect(p1.get('p1-kicker')!.at).toBe(600)
    expect(['text-rise', 'track-in', 'wipe']).toContain(effectOf(plan, 0, 'p1-title')!.effect)
    expect(effectOf(plan, 0, 'p1-img')).toMatchObject({ effect: 'ink-roll', params: { passes: 1 } })
    // p2 from the right (Dot's relayout made its art-0 a full-page ground, which fades);
    // its stats wait for a click and count up
    expect(effectOf(plan, 1, 'art-0')!.effect).toBe('fade')
    expect(effectOf(plan, 1, 'p2-img')!.params).toMatchObject({ from: 'right' })
    expect(effectOf(plan, 1, 'p2-stat1')).toMatchObject({ effect: 'count-up', trigger: 'click' })
    // the stamp: the closing page's short label, and labels across the deck (7.11)
    expect(effectOf(plan, 6, 'p5-buna')!.effect).toBe('stamp')
    for (const i of [0, 1, 2, 3, 4, 5, 6]) expect(steps(plan, i, t).end).toBeLessThanOrEqual(4000)
    // until they are built, ink roll and press play as PowerPoint's wipe, the stamp as a zoom
    const now = writesOnlyRegistered(t)
    for (const [id, kind, fallback] of [
      ['ink-roll', 'element', 'wipe'],
      ['press', 'transition', 'wipe'],
      ['stamp', 'element', 'zoom'],
    ] as const)
      expect(now.report.fallbacks[id]).toBe(isRegistered(id, kind) ? undefined : fallback)
    expect(summary(plan, t)).toMatchSnapshot()
  })

  it('8.2 route deck: placeholder fades replaced, the route draws and its nodes pop along it', () => {
    const t = load('presentation-kilimanjaro-charity-climb-tl022')
    const plan = choreograph(t, later)
    expect(['v1', 'v2']).toContain(plan.existing.by)
    expect(plan.palette).toMatchObject({ S: 'brush-reveal', X: 'brush-wipe', X2: 'parallax-push' })
    // the uniform fade 550 placeholders are replaced by the family's rotation (7.11)
    const turns = plan.pages.map((p) => String(p.transition?.effect))
    expect(turns[0]).toBe('fade')
    for (const e of turns.slice(1))
      expect(['brush-wipe', 'page-curl', 'parallax-push', 'fade', 'morph']).toContain(e)
    for (let i = 2; i < turns.length; i++) expect(turns[i]).not.toBe(turns[i - 1])
    // the cover's full-bleed mountain fades in under the page camera
    expect(effectOf(plan, 0, 'mountain')).toMatchObject({ effect: 'fade', duration: 900 })
    expect(plan.pages[0]!.camera).toEqual({ move: 'push-in' })
    expect(effectOf(plan, 1, 'water-blob')).toMatchObject({
      effect: 'brush-reveal',
      duration: 1200,
    })
    // the route: drawn at constant speed, the seven day rings as the head passes them
    const route = steps(plan, 2, t).out
    expect(route.get('climbing-route')!.a).toMatchObject({ effect: 'route-draw', duration: 2600 })
    const rings = [0, 1, 2, 3, 4, 5, 6].map((k) => route.get(`day-ring-${k}`)!)
    expect(rings.every((r) => String(r.a.effect) === 'squash-pop')).toBe(true)
    for (let k = 1; k < 7; k++) expect(rings[k]!.at).toBeGreaterThan(rings[k - 1]!.at)
    expect(rings[0]!.at).toBeGreaterThanOrEqual(route.get('climbing-route')!.at)
    expect(rings[6]!.at).toBeLessThanOrEqual(route.get('climbing-route')!.at + 2600)
    expect(route.get('summit-flag')!.a.effect).toBe('draw-on')
    expect(plan.pages[2]!.content).toBe('timeline')
    // the twelve portraits reveal through their round shape
    expect(effectOf(plan, 3, 'team-photo-0')!.effect).toBe('iris')
    expect(effectOf(plan, 6, 'give-link')).toMatchObject({
      effect: 'scale-in',
      easing: 'overshoot',
    })
    writesOnlyRegistered(t)
    expect(summary(plan, t)).toMatchSnapshot()
  })

  it("a website's planned scroll parallax is always clearly visible (motion.md 6.3)", () => {
    let seen = 0
    for (const id of [
      'website-aangan-print-fair-g12150',
      'website-rimba-pulih-morning-walks-g31299',
      'website-one-more-chair-g32496',
    ]) {
      const plan = choreograph(load(id), { ...later, parallax: true })
      const t = JSON.parse(writePlanV2(read(id), plan))
      for (const p of t.pages) {
        const rates = parallaxRates(p, { width: t.width, height: p.height ?? t.height })
        seen += rates.length
        for (const r of rates)
          expect(r.rate, `${id} ${r.el.id}`).toBeGreaterThanOrEqual(PARALLAX_MIN_RATE)
      }
    }
    expect(seen).toBeGreaterThan(0)
  })

  it('8.3 risograph website: plates register on the hero, no transitions, the footer still', () => {
    const t = load('website-aangan-print-fair-g12150')
    const plan = choreograph(t, { ...later, parallax: true })
    expect(plan.level).toBe('full')
    expect(plan.palette).toMatchObject({ S: 'plate-register', X: 'plate-slide' })
    expect(effectOf(plan, 0, 'art-0')).toMatchObject({ effect: 'plate-register' })
    expect(plan.pages[0]!.elements.get('art-0')!.map((a) => a.effect)).toContain('scroll-parallax')
    expect(['text-rise', 'track-in', 'wipe']).toContain(effectOf(plan, 0, 'title')!.effect)
    expect(effectOf(plan, 0, 'cta')).toMatchObject({ effect: 'scale-in', easing: 'overshoot' })
    expect(plan.pages[0]!.elements.get('cta')!.map((a) => a.trigger)).toContain('hover')
    for (const p of plan.pages) {
      expect(p.transition).toBeUndefined()
      expect(p.elements.has('footer-contact')).toBe(false)
    }
    writesOnlyRegistered(t)
    expect(summary(plan, t)).toMatchSnapshot()
  })

  it('8.4 parody website (web1): windows drag, WordArt titles, checkerboard page changes', () => {
    const t = { ...load('website-mexico-courtyard-nights-g10039'), styles: ['web1'] }
    const plan = choreograph(t, { ...later, level: 'full' })
    expect(plan.family.family).toBe('kitsch-web')
    expect(plan.palette).toMatchObject({
      S: 'window-drag',
      T: 'wordart-bounce',
      P: 'pixel-resolve',
      X: 'checkerboard',
    })
    expect(effectOf(plan, 0, 'image-9')!.effect).toBe('window-drag')
    expect(effectOf(plan, 0, 'text-11')!.effect).toBe('wordart-bounce')
    expect(effectOf(plan, 0, 'image-10')!.effect).toBe('pixel-resolve')
    expect(effectOf(plan, 0, 'image-9')!.easing).toBe('on-threes')
    expect(plan.pages.slice(1).every((p) => String(p.transition?.effect) === 'checkerboard')).toBe(
      true,
    )
    expect(summary(plan, t)).toMatchSnapshot()
  })

  it('8.5 paper-layers app (gate forced): a subtle fold-up, quiet entrances, shared axis', () => {
    const t = load('mobile-app-kenya-listening-waypoints-g8633')
    // every app animates since 7.13; the gate no longer needs forcing
    expect(choreograph(t, later).level).toBe('subtle')
    const plan = choreograph(t, { ...later, level: 'subtle' })
    expect(effectOf(plan, 0, 'g8633-home-wayfinding-collage')!.effect).toBe('fold-up')
    expect(effectOf(plan, 0, 'g8633-home-primary-cta')!.effect).toBe('scale-in')
    expect(steps(plan, 0, t).end).toBeLessThanOrEqual(600)
    // the tab bar never enters; its tabs only press (7.13)
    for (const k of [0, 1, 2, 3])
      for (const a of plan.pages[0]!.elements.get(`g8633-home-tab-${k}`) ?? [])
        expect(a).toMatchObject({ effect: 'tap-press', trigger: 'hover' })
    expect(plan.pages[0]!.elements.has('g8633-home-status-time')).toBe(false)
    // screens arrive by the app forms (7.12): a shared axis, or a container from a picture,
    // or a fade through between tabs
    const forms = ['shared-axis', 'container-transform', 'fade-through']
    expect(plan.pages.slice(1).every((p) => forms.includes(String(p.transition?.effect)))).toBe(
      true,
    )
    expect(summary(plan, t)).toMatchSnapshot()
  })

  it('8.6 chalkboard video: chalk-written titles, eraser wipes, times from the labels', () => {
    const t = load('video-jeju-room-study-video-boards-g4419')
    const plan = choreograph(t, later)
    expect(plan.palette).toMatchObject({ S: 'scribble-in', title: 'chalk-write', X: 'eraser-wipe' })
    // the cover from black, then chalk's rotation (7.11); the times follow the labels
    const turns = plan.pages.map((p) => p.transition!)
    expect(turns[0]).toEqual({ effect: 'fade', duration: 900 })
    for (const tr of turns.slice(1))
      expect(['eraser-wipe', 'wipe', 'page-curl']).toContain(tr.effect)
    expect(plan.pages.map((p, i) => p.advanceAfter! + turns[i]!.duration)).toEqual([
      4000, 4000, 5000,
    ])
    for (const i of [0, 1, 2]) {
      expect(effectOf(plan, i, 'title')!.effect).toBe('chalk-write')
      expect(steps(plan, i, t).end).toBeLessThanOrEqual(plan.pages[i]!.advanceAfter! * 0.45)
    }
    expect(effectOf(plan, 0, 'art-2')!.effect).toBe('scribble-in')
    expect(summary(plan, t)).toMatchSnapshot()
  })

  it('8.7 photo mobile video: focus in under Ken Burns, a layered scene, the page time', () => {
    const t = load('mobile-video-epure-garden-drop-g7064')
    const plan = choreograph(t, later)
    expect(plan.family.family).toBe('photo-editorial')
    expect(plan.pages[0]!.elements.get('image1')!.map((a) => `${a.effect}:${a.trigger}`)).toEqual([
      'focus-in:auto',
      'ken-burns:loop',
    ])
    // a layered scene (7.14): the photo far, the text over it near, the bands still
    expect(plan.pages[0]!.camera).toEqual({ move: 'depth-parallax' })
    expect(plan.pages[0]!.depth.get('image1')).toBe(-1)
    for (const id of ['text6', 'text9']) expect(plan.pages[0]!.depth.get(id)).toBe(0.3)
    for (const id of ['shape5', 'text4']) expect(plan.pages[0]!.depth.has(id)).toBe(false)
    expect(['text-rise', 'text-blur', 'track-in', 'wipe']).toContain(
      effectOf(plan, 0, 'text4')!.effect,
    )
    // 2.3 s of sequence + 2.5 s of reading + the last page's second: 5.8 s (±10 %)
    expect(timeOf(plan, t, 0)).toBeGreaterThanOrEqual(5800 * 0.9)
    expect(timeOf(plan, t, 0)).toBeLessThanOrEqual(5800 * 1.1)
    expect(summary(plan, t)).toMatchSnapshot()
  })

  it('8.8 scrapbook story: cut-outs drop on twos, the title pops', () => {
    const t = load('story-puppy-first-year-tl020')
    const plan = choreograph(t, later)
    expect(plan.family.family).toBe('collage-scrapbook')
    expect(['text-pop', 'text-rise', 'track-in']).toContain(effectOf(plan, 0, 'title')!.effect)
    for (let k = 0; k < 5; k++)
      expect(['cutout-drop', 'tape']).toContain(effectOf(plan, 0, `moment${k}`)!.effect)
    expect(effectOf(plan, 0, 'doodles')!.effect).toBe('fade')
    const time = timeOf(plan, t, 0)!
    expect(time).toBeLessThanOrEqual(15000)
    expect(summary(plan, t)).toMatchSnapshot()
  })

  it('8.9 Art Deco invitation (gate forced): titles track in within the 2.5 s intro', () => {
    const t = load('invitation-jet-deau-leman-gala-g1977')
    const plan = choreograph(t, { ...later, level: 'intro' })
    expect(plan.palette).toMatchObject({ S: 'fan-reveal', title: 'track-in' })
    const title = [...plan.pages[0]!.elements.entries()].find(
      ([, l]) => String(l[0]!.effect) === 'track-in',
    )
    expect(title).toBeDefined()
    expect(steps(plan, 0, t).end).toBeLessThanOrEqual(2500)
    expect(plan.pages[0]!.transition).toBeUndefined()
    expect(summary(plan, t)).toMatchSnapshot()
  })

  it('8.10 meme tier list (test-built): captions slam, rows slam in, stickers drop best first', () => {
    const shape = (id: string, x: number, y: number, w: number, h: number): CanvasElement =>
      ({
        id,
        type: 'shape',
        shapeId: 'rect',
        x,
        y,
        width: w,
        height: h,
        rotation: 0,
        opacity: 1,
        fill: '#000000',
        stroke: '#000000',
        strokeWidth: 0,
      }) as unknown as CanvasElement
    const label = (
      id: string,
      x: number,
      y: number,
      w: number,
      h: number,
      value: string,
      role = 'label',
    ): CanvasElement =>
      ({
        id,
        type: 'text',
        role,
        text: value,
        x,
        y,
        width: w,
        height: h,
        rotation: 0,
        opacity: 1,
        fontFamily: 'Anton',
        fontSize: 64,
        fontWeight: 400,
        italic: false,
        underline: false,
        strike: false,
        align: 'center',
        color: '#000000',
      }) as unknown as CanvasElement
    const rows = ['S', 'A', 'B', 'C', 'D'].map((tier, i) => ({
      id: `row-${tier}`,
      type: 'group' as const,
      role: 'item' as const,
      x: 40,
      y: 220 + i * 190,
      width: 1000,
      height: 180,
      rotation: 0,
      opacity: 1,
      children: [
        shape(`band-${tier}`, 0, 0, 1000, 180),
        label(`tier-${tier}`, 0, 40, 160, 100, tier),
      ],
    }))
    const inRow = [0, 0, 1, 1, 2, 3, 4, 4]
    const stickers = inRow.map((r, k) => ({
      id: `sticker-${k}`,
      type: 'image' as const,
      role: 'picture' as const,
      src: `asset:sticker-${k}.webp`,
      x: 220 + (k % 2) * 300,
      y: 235 + r * 190,
      width: 150,
      height: 150,
      rotation: 0,
      opacity: 1,
    }))
    const t: ChoreoInput = {
      id: 'social-post-tier-list',
      category: 'social-post',
      styles: ['round-face-meme'],
      tags: ['tier list', 'meme'],
      width: 1080,
      height: 1350,
      pages: [
        {
          id: 'p1',
          background: '#ffffff',
          elements: [
            label('title', 40, 60, 1000, 120, 'Office snacks, ranked', 'title'),
            ...(rows as unknown as CanvasElement[]),
            ...(stickers as unknown as CanvasElement[]),
            label('caption', 40, 1200, 1000, 100, 'fight me', 'caption'),
          ],
        } as Page,
      ],
    }
    const plan = choreograph(t, { ...later, level: 'intro' })
    expect(plan.family.family).toBe('meme')
    const s = steps(plan, 0, t).out
    expect(s.get('title')).toMatchObject({ at: 0, a: { effect: 'caption-slam' } })
    expect(['S', 'A', 'B', 'C', 'D'].map((x) => s.get(`row-${x}`)!.at)).toEqual([
      300, 380, 460, 540, 620,
    ])
    expect(s.get('row-S')!.a.effect).toBe('block-slam')
    expect(stickers.map((x) => s.get(x.id)!.at)).toEqual([
      800, 940, 1080, 1220, 1360, 1500, 1640, 1780,
    ])
    expect(s.get('sticker-0')!.a.effect).toBe('tier-drop')
    expect(s.get('caption')!.a.effect).toBe('caption-slam')
    expect(s.get('caption')!.at).toBeGreaterThanOrEqual(2000)
    expect(
      plan.pages[0]!.elements.get('sticker-7')!.map((a) => `${a.effect}:${a.trigger}`),
    ).toContain('wiggle:loop')
    expect(summary(plan, t)).toMatchSnapshot()
  })
})

describe('auto-animate v2 tool', () => {
  it('the v2 writer edits motion fields in place, validates, and writes the same twice', () => {
    for (const id of [
      'presentation-kilimanjaro-charity-climb-tl022',
      'video-jeju-room-study-video-boards-g4419',
      'presentation-local1000-ethiopian-coffee-ceremony-buna-export-g20368',
    ]) {
      const text = read(id)
      const plan = planTemplateV2(JSON.parse(text), ctx)
      const out: string = writePlanV2(text, plan)
      // the data is the template with the plan applied
      expect(JSON.parse(out)).toEqual(applyPlan(JSON.parse(text), plan))
      // every line that is not motion is still there, in order
      const motion =
        /"(animation|animations|effect|duration|delay|trigger|order|byParagraph|params|easing|from|passes|transition|advanceAfter|camera|move|depth|split|sync|kind|amount|pivot|edge|strokes|line|density|layers|motion|family|palette|version)"|^\s*"[a-z0-9-]+"$|^\s*[{}\][,]*$/
      const lines = out.split('\n').map((l) => l.replace(/,$/, ''))
      let at = 0
      for (const line of text.split('\n').map((l) => l.replace(/,$/, ''))) {
        if (motion.test(line)) continue
        while (at < lines.length && lines[at] !== line) at++
        expect(at, line).toBeLessThan(lines.length)
        at++
      }
      const t2 = JSON.parse(out)
      expect(t2.motion).toMatchObject({ family: plan.family.family, version: 3 })
      expect(writePlanV2(out, planTemplateV2(t2, ctx))).toBe(out)
    }
  })

  it('the tool skips hand-made motion and print-first templates', () => {
    const hand = JSON.parse(read('presentation-tidal-marsh-restoration-report-g2262'))
    expect(planTemplateV2(hand, ctx).skip).toBe('hand-made')
    const resume = {
      ...JSON.parse(read('presentation-kilimanjaro-charity-climb-tl022')),
      category: 'resume',
    }
    expect(planTemplateV2(resume, ctx).skip).toBe('print-first')
  })

  it('the hand-made flagships of the photo, painting and drawing families are skipped', () => {
    for (const id of [
      'presentation-helios-built-horizon-g13288',
      'presentation-ledger-green-lane-g5005',
      'presentation-glaze-and-thread-g8711',
      'presentation-northbound-move-map-g13176',
      'presentation-maof-rooftop-zine-g13086',
      'presentation-singapore-order-handover-case-g4580',
      'presentation-jamaica-clubhouse-garden-review-g4568',
      'presentation-bandung-library-fifty-years-tl001',
      'presentation-atelier-linen-sample-register-g5380',
      'presentation-little-stage-lab-g10409',
      'presentation-kenya-cloudline-learning-identity-g4552',
      'presentation-shanghai-cloud-route-g6346',
      'presentation-ireland-weather-screenings-g8615',
      'presentation-jamaica-sound-specimens-g8064',
      'presentation-prairie-porch-g12231',
      'presentation-puddle-instruments-g12412',
      'presentation-scotland-trail-reading-g10032',
      'presentation-tiny-bean-first-year-tl031',
      'presentation-ireland-room-for-weather-g12313',
      'website-listening-courtyard-g6503',
      'website-slant-room-g12017',
    ]) {
      const t = load(id)
      expect(t.motion?.version, id).toBeUndefined()
      expect(planTemplateV2(t, ctx).skip, id).toBe('hand-made')
    }
  })

  it('at least a third of picture templates use parallax in each animated category', () => {
    // a population: thirty picture posts of a family without parallax fits
    const base = JSON.parse(read('invitation-jet-deau-leman-gala-g1977'))
    const posts = Array.from({ length: 30 }, (_, i) => ({
      ...base,
      id: `social-post-share-${i}`,
      category: 'social-post',
      styles: ['woodcut'],
      pages: [
        {
          id: 'p1',
          background: '#ffffff',
          elements: [
            {
              id: 'pic',
              type: 'image',
              role: 'picture',
              src: 'asset:x.webp',
              x: 0,
              y: 0,
              width: 1000,
              height: 900,
              rotation: 0,
              opacity: 1,
            },
            {
              id: 'title',
              type: 'text',
              role: 'title',
              text: 'Title',
              x: 60,
              y: 1000,
              width: 880,
              height: 120,
              rotation: 0,
              opacity: 1,
              fontFamily: 'Inter',
              fontSize: 72,
              fontWeight: 700,
              italic: false,
              underline: false,
              strike: false,
              align: 'left',
              color: '#000000',
            },
          ],
        },
      ],
    }))
    const set = parallaxSet(posts, ctx)
    const open = posts.filter(
      (t) => !choreograph(t, ctx).skip && choreograph(t, ctx).level === 'intro',
    )
    const withParallax = open.filter(
      (t) => planTemplateV2(t, ctx, { parallax: set }).depthMotion.intended,
    )
    expect(withParallax.length / open.length).toBeGreaterThanOrEqual(0.34)
    // the same set every run
    expect([...parallaxSet(posts, ctx)]).toEqual([...set])
  })

  it('at least a third of picture websites take scroll parallax (7.14)', () => {
    // sixty copies of a picture website whose pictures can all parallax: about 40 % of
    // them only hover (7.13's gate)
    const base = load('website-a-cushion-for-two-g10422')
    const sites = Array.from({ length: 60 }, (_, i) => ({
      ...base,
      id: `website-share-${i}`,
      styles: ['woodcut'],
    }))
    const set = parallaxSet(sites, ctx)
    const pictured = sites.filter((t) => {
      const plan = choreograph(t, ctx)
      return !plan.skip && plan.pictured && plan.level !== 'none'
    })
    expect(pictured.some((t) => choreograph(t, ctx).level === 'hover')).toBe(true)
    const scrolling = pictured.filter((t) =>
      planTemplateV2(t, ctx, { parallax: set }).pages.some((p) =>
        [...p.elements.values()].some((list) => list.some((a) => a.effect === 'scroll-parallax')),
      ),
    )
    expect(scrolling.length / pictured.length).toBeGreaterThanOrEqual(0.34)
  })
})
