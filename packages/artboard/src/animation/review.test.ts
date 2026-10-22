// SPDX-License-Identifier: Apache-2.0
// Fixes from the motion code review (2026-10-22): each test pins one bug that was found.
import { describe, expect, it } from 'vitest'
import { createPage, createShape, createText } from '../utils/factory'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { EFFECTS } from './effects/index'
import { countToken, countUpFrames } from './countup'
import { animatedSegments } from './segment'
import { scramble } from './effects/kit'
import { choreograph, spaced, timeLabel } from './choreograph'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createImage } from '../utils/factory'
import { buildTimeline, compileEffect } from './timeline'
import { frameAt } from './frame'
import { easing } from './easing'

const SIZE = { width: 1920, height: 1080, seed: 'review' }
const anim = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 500,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const page = (elements: CanvasElement[]): Page => ({ ...createPage(), elements })

describe('the timeline', () => {
  it('a stepped effect of no duration compiles to finite keyframe offsets', () => {
    const el = createShape({ x: 100, y: 100, width: 200, height: 100 })
    for (const effect of Object.values(EFFECTS).filter((e) => e.fps)) {
      const out = compileEffect({ effect: effect.id, duration: 0 }, el, SIZE)
      for (const f of out.kf ?? []) expect(Number.isFinite(f.o), effect.id).toBe(true)
    }
  })

  it('a synced By Paragraph build keeps its paragraphs one after the other', () => {
    const lead = createShape({ animation: anim({ duration: 600, delay: 300, order: 1 }) })
    const text = createText({
      text: 'One\nTwo\nThree',
      animation: anim({ duration: 400, byParagraph: true, sync: lead.id, delay: 100 }),
    })
    const t = buildTimeline(page([text, lead]), SIZE)
    let at = 0
    const starts = t.auto.map((s) => [s.id, s.paragraph, (at += s.delay)])
    // unsynced: paragraph 0 at 100, the lead at 400 (ends 1000), paragraphs 1 and 2 at
    // 1000 and 1400. Synced, paragraph 0 starts with the lead plus its delay (500) and
    // the later paragraphs move with it (+400), still one after the other.
    expect(starts).toEqual([
      [lead.id, undefined, 400],
      [text.id, 0, 500],
      [text.id, 1, 1400],
      [text.id, 2, 1800],
    ])
  })
})

describe('humour effects', () => {
  const el = createShape({ x: 100, y: 100, width: 600, height: 400 })
  const ordered = (kf: { o: number }[]) =>
    kf.every((f, i) => f.o >= 0 && f.o <= 1 && (!i || f.o >= kf[i - 1]!.o))

  it('fireworks pieces have keyframe offsets the browser accepts', () => {
    for (const shells of [1, 2, 3, 4]) {
      const out = compileEffect(
        { effect: 'fireworks', duration: 2400, params: { shells } },
        el,
        SIZE,
      )
      for (const p of out.pieces ?? []) expect(ordered(p.kf), `${shells} shells`).toBe(true)
    }
  })

  it('four fireworks shells burst with the same number of sparks', () => {
    const out = compileEffect(
      { effect: 'fireworks', duration: 2400, params: { shells: 4 } },
      el,
      SIZE,
    )
    const pieces = out.pieces ?? []
    const shells = pieces.flatMap((p, i) => (p.look === 'dot' ? [i] : []))
    expect(shells).toHaveLength(4)
    const sizes = shells.map((at, k) => (shells[k + 1] ?? pieces.length) - at - 1)
    expect(new Set(sizes).size).toBe(1)
    expect(pieces.length).toBeLessThanOrEqual(64)
  })

  it('blink and deep fry stay at three flashes a second or fewer at any duration', () => {
    for (const duration of [200, 300, 500, 1000, 1200]) {
      const blink = compileEffect({ effect: 'blink', duration, params: { rate: 3 } }, el, SIZE)
      const offs = (blink.kf ?? []).filter((f) => f.opacity === 0 && f.o < 1).length
      expect(offs / (duration / 1000), `blink ${duration}`).toBeLessThanOrEqual(3)
      const fry = compileEffect({ effect: 'deep-fry', duration, params: { pulse: 3 } }, el, SIZE)
      const sat = (fry.kf ?? []).map((f) => f.saturate ?? 1)
      // peaks of the saturation pulse
      const peaks = sat.filter(
        (v, i) => i > 0 && i < sat.length - 1 && v > sat[i - 1]! && v >= sat[i + 1]!,
      )
      expect(peaks.length / (duration / 1000), `deep-fry ${duration}`).toBeLessThanOrEqual(3)
    }
  })

  it('piece colours are plain CSS colours: nothing that could load', () => {
    const bad = 'url(https://example.com/a.png)'
    for (const [effect, params] of [
      ['glitter', { color: bad }],
      ['fireworks', { gold: bad, red: bad }],
      ['hourglass', { sand: bad }],
      ['chat-pop', { dots: bad }],
      ['cursor-trail', { color: bad }],
    ] as const) {
      const out = compileEffect({ effect, duration: 1800, params }, el, SIZE)
      expect(out.pieces?.length, effect).toBeGreaterThan(0)
      for (const p of out.pieces ?? []) expect(p.color ?? '', effect).not.toContain('url(')
    }
  })
})

describe('keyframes the browser plays as written', () => {
  // the player writes one CSS property from each of these groups of frame fields
  const GROUPS = [
    ['x', 'y', 'xp', 'yp'],
    ['scale', 'squash', 'sy', 'sx'],
    ['bright', 'gray', 'sepia', 'blur', 'saturate', 'contrast', 'hue', 'lift', 'plates', 'glow'],
  ]

  it('set every field of a CSS property they touch, so the browser shows what the sampler says', () => {
    const el = createShape({ x: 100, y: 100, width: 600, height: 400 })
    for (const effect of Object.values(EFFECTS)) {
      const out = compileEffect({ effect: effect.id, duration: effect.duration || 500 }, el, SIZE)
      if (!out.kf) continue
      const used = GROUPS.map((g) => g.filter((p) => out.kf!.some((f) => p in f)))
      for (const f of out.kf)
        for (const g of used) {
          const set = g.filter((p) => (f as unknown as Record<string, unknown>)[p] !== undefined)
          if (set.length) expect(set, `${effect.id} at ${f.o}`).toEqual(g)
        }
    }
  })

  it('film-develop is as bright in the browser as in the sampler halfway through', () => {
    const el = createShape({ x: 100, y: 100, width: 600, height: 400 })
    const out = compileEffect({ effect: 'film-develop', duration: 1800 }, el, SIZE)
    const at = out.kf!.find((f) => f.o === 0.6)!
    expect(at.bright).toBeCloseTo(frameAt(out.kf!, 0.6, easing(out.ease)).bright!, 5)
    expect(at.bright).toBeGreaterThan(1)
  })
})

describe('text effects', () => {
  it('chalk-write by word writes every word', () => {
    const el = createText({ text: 'Hello big world' })
    const out = compileEffect({ effect: 'chalk-write', duration: 1200, split: 'word' }, el, SIZE, {
      text: 'Hello big world',
    })
    expect(out.seg).toMatchObject({ by: 'word', n: 3 })
    expect(out.seg!.per).toHaveLength(3)
  })
})

describe('count up', () => {
  it('words that begin like a month, and "am", do not stop a count', () => {
    for (const text of [
      'Market share 45%',
      'Decrease 12%',
      'Junior staff 120',
      'I am 30',
      'Mayors 12',
    ])
      expect(countToken(text), text).not.toBeNull()
    for (const text of ['Jan 2024', 'March 3', '3 May', 'Sept. 12', '10 am', '9pm', '14 Nov'])
      expect(countToken(text), text).toBeNull()
  })
})

describe('parameters from a file', () => {
  it('a parameter that is not a number never makes a frame NaN', () => {
    const el = createText({ text: 'Hello world', x: 100, y: 100, width: 600, height: 200 })
    const bad: string[] = []
    const finite = (v: unknown): boolean =>
      typeof v === 'number' ? Number.isFinite(v) : Array.isArray(v) ? v.every(finite) : true
    for (const effect of Object.values(EFFECTS)) {
      for (const name of Object.keys(effect.params ?? {})) {
        if (typeof effect.params![name] !== 'number') continue
        const out = compileEffect(
          { effect: effect.id, duration: effect.duration || 500, params: { [name]: 'left' } },
          el,
          SIZE,
          { text: 'Hello world' },
        )
        const frames = [...(out.kf ?? []), ...(out.pieces ?? []).flatMap((p) => p.kf)]
        if (!frames.every((f) => Object.values(f).every(finite))) bad.push(`${effect.id}.${name}`)
      }
    }
    expect(bad).toEqual([])
  })
})

describe('short effects', () => {
  it('every effect at any duration has keyframe offsets the browser accepts', () => {
    const el = createText({ text: 'Hello world', x: 100, y: 100, width: 600, height: 200 })
    const bad = new Set<string>()
    const ok = (kf: { o: number }[]) =>
      kf.every((f, i) => f.o >= 0 && f.o <= 1 && (!i || f.o >= kf[i - 1]!.o))
    for (const effect of Object.values(EFFECTS))
      for (const duration of [1, 50, 150, 300, 20000]) {
        const out = compileEffect({ effect: effect.id, duration }, el, SIZE, {
          text: 'Hello world',
        })
        const lists = [
          out.kf ?? [],
          ...(out.pieces ?? []).map((p) => p.kf),
          ...(out.parts ?? []).map((p) => p.kf),
        ]
        if (!lists.every(ok)) bad.add(`${effect.id} ${duration}`)
      }
    expect([...bad]).toEqual([])
  })
})

describe('auto-animate time labels', () => {
  it('decades are not time labels', () => {
    for (const text of ['the 1990–2000s', '1980–1990s', '1970-1980s'])
      expect(timeLabel(text), text).toBeNull()
  })

  it('time labels in other scripts, digits and dashes', () => {
    expect(timeLabel('4-8 с')).toEqual([4, 8])
    expect(timeLabel('٠–٤ ث')).toEqual([0, 4])
    expect(timeLabel('०-४ s')).toEqual([0, 4])
    expect(timeLabel('0～4秒')).toEqual([0, 4])
    expect(timeLabel('0：00－0：10')).toEqual([0, 10])
    expect(timeLabel('4−8 s')).toEqual([4, 8])
  })
})

describe('auto-animate page times', () => {
  it('neighbouring video pages end up 300 ms apart at least', () => {
    const cases: [number[], number[]][] = [
      [
        [3700, 3700, 4000],
        [8, 9, 8],
      ],
      [
        [3000, 3100, 3200, 3300],
        [1, 2, 3, 4],
      ],
      [
        [5000, 4900, 4800],
        [9, 5, 1],
      ],
    ]
    for (const [times, words] of cases) {
      const out = spaced(times, words) as number[]
      for (let i = 1; i < out.length; i++)
        expect(Math.abs(out[i]! - out[i - 1]!), `${times} → ${out}`).toBeGreaterThanOrEqual(300)
    }
  })

  it('a clock range longer than a minute is a time of day, not a page time', () => {
    expect(timeLabel('9:00–12:00')).toBeNull()
    expect(timeLabel('0:12–0:18')).toEqual([12, 18])
  })
})

describe('auto-animate stories', () => {
  it("a story's pages are 15 s at most, the last one too", () => {
    const styles: { id: string; category: string }[] = JSON.parse(
      readFileSync(join(import.meta.dirname, '../../../stylepick/data/styles.json'), 'utf8'),
    )
    const categories = new Map(styles.map((s) => [s.id, s.category]))
    const pages = ['0–20 s', '20–40 s'].map((label, i) => ({
      ...createPage(),
      id: `story-${i}`,
      elements: [
        createText({
          id: `label-${i}`,
          role: 'label' as never,
          x: 100,
          y: 60,
          width: 400,
          height: 40,
          text: label,
        }),
        createText({
          id: `title-${i}`,
          role: 'title' as never,
          x: 100,
          y: 300,
          width: 900,
          height: 200,
          text: 'A title',
        }),
        createImage({
          id: `pic-${i}`,
          role: 'picture' as never,
          x: 0,
          y: 600,
          width: 1080,
          height: 900,
          src: `asset:${i}.webp`,
        }),
      ],
    }))
    const plan = choreograph(
      {
        id: 'story-cap',
        category: 'social-story',
        styles: ['chalkboard'],
        width: 1080,
        height: 1920,
        pages,
      },
      { categoryOf: (id) => categories.get(id) },
    )
    for (const p of plan.pages) expect(p.advanceAfter).toBeLessThanOrEqual(15000)
  })
})

describe('auto-animate report', () => {
  it('every transition a deck writes is in the report and its slot in the palette', () => {
    const styles: { id: string; category: string }[] = JSON.parse(
      readFileSync(join(import.meta.dirname, '../../../stylepick/data/styles.json'), 'utf8'),
    )
    const categories = new Map(styles.map((s) => [s.id, s.category]))
    const pages = (['title', 'content', 'content', 'content'] as const).map((role, i) => ({
      ...createPage(),
      id: `p-${i}`,
      role,
      elements: [
        createText({
          id: `title-${i}`,
          role: 'title' as never,
          x: 100,
          y: 100,
          width: 900,
          height: 160,
          text: 'Coffee',
        }),
        createText({
          id: `body-${i}`,
          role: 'body' as never,
          x: 100,
          y: 400,
          width: 800,
          height: 300,
          text: 'Beans and smoke',
        }),
      ],
    }))
    for (const style of ['woodcut', 'chalkboard', 'risograph', 'gouache-flat', 'swiss']) {
      const plan = choreograph(
        {
          id: `deck-${style}`,
          category: 'presentation',
          styles: [style],
          width: 1920,
          height: 1080,
          pages,
        },
        { categoryOf: (id) => categories.get(id) },
      )
      const used = new Map<string, number>()
      for (const pg of plan.pages)
        if (pg.transition) used.set(pg.transition.effect, (used.get(pg.transition.effect) ?? 0) + 1)
      for (const [effect, n] of used)
        expect(plan.report.written[effect] ?? 0, `${style}: ${effect}`).toBeGreaterThanOrEqual(n)
      const slots = [plan.palette.X, plan.palette.X2].filter(Boolean).map(String)
      for (const slot of slots) {
        const resolved = plan.pages.some((pg) => pg.transition && plan.report.intended[slot])
        if (!resolved) continue
        expect(plan.motion.palette, `${style}: ${slot}`).toContain(slot)
      }
    }
  })
})

describe('auto-animate looks', () => {
  it('a typographic template titles by word in 1200 ms', () => {
    const styles: { id: string; category: string }[] = JSON.parse(
      readFileSync(join(import.meta.dirname, '../../../stylepick/data/styles.json'), 'utf8'),
    )
    const categories = new Map(styles.map((s) => [s.id, s.category]))
    const pages = [0, 1].map((i) => ({
      ...createPage(),
      id: `p-${i}`,
      role: (i ? 'content' : 'title') as never,
      elements: [
        createText({
          id: `title-${i}`,
          role: 'title' as never,
          x: 100,
          y: 100,
          width: 1600,
          height: 400,
          fontSize: 160,
          text: 'Big type',
        }),
        createText({
          id: `body-${i}`,
          role: 'body' as never,
          x: 100,
          y: 700,
          width: 800,
          height: 100,
          text: 'Small text',
        }),
      ],
    }))
    const plan = choreograph(
      {
        id: 'typo',
        category: 'presentation',
        styles: ['swiss'],
        looks: ['typographic'],
        width: 1920,
        height: 1080,
        pages,
      },
      { categoryOf: (id) => categories.get(id) },
    )
    const title = plan.pages[0]!.elements.get('title-0')![0]!
    expect(title).toMatchObject({ effect: 'text-rise', duration: 1200, split: 'word' })
  })
})

describe('segmentation', () => {
  it('opening punctuation and currency signs go with the word after them', () => {
    const words = (t: string) => animatedSegments(t, 'word').map((s) => s.s)
    expect(words('(quoted) «text»')).toEqual(['(quoted)', '«text»'])
    expect(words('“Hello,” she said')).toEqual(['“Hello,”', 'she', 'said'])
    expect(words('$1,200 now')).toEqual(['$1,200', 'now'])
    const graphemes = animatedSegments('(ab)', 'grapheme')
    expect(new Set(graphemes.map((g) => g.w)).size).toBe(1)
  })
})

describe('scrambled characters', () => {
  it('decode and flip-board scramble through whole graphemes of the text', () => {
    const own = new Set(['G', 'o', '👍🏽', '🇯🇵', '!'])
    for (const ch of scramble('👍🏽', 'Go 👍🏽 🇯🇵!', 40, 7)) expect(own.has(ch), ch).toBe(true)
  })
})

describe('count up widths', () => {
  it('a number written with leading zeros keeps them while it counts', () => {
    for (const text of ['007', '0042 pts']) {
      const { frames, number } = countUpFrames(text, 1000)!
      for (const f of frames) expect(f.length, f).toBe(number.length)
    }
  })
})

describe('routes on shapes', () => {
  it("route-draw's follower rides a shape's outline in page px, not its 0–100 box", () => {
    const shape = createShape({
      x: 0,
      y: 0,
      width: 400,
      height: 200,
      strokeWidth: 3,
      stroke: '#000',
    })
    ;(shape as { path?: string }).path = 'M0,50 L100,50'
    shape.animation = { effect: 'route-draw', duration: 1600, delay: 0, trigger: 'auto', order: 0 }
    const step = buildTimeline(page([shape]), SIZE).auto[0]!
    const follower = step.parts!.find((p) => p.part === 'follower')!
    expect(follower.kf.at(-1)!.x).toBeCloseTo(400, 0)
  })
})
