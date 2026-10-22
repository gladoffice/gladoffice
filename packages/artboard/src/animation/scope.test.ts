// SPDX-License-Identifier: Apache-2.0
// Every on-screen design moves (docs/spec/motion.md, 7.13): gates, app presses and links,
// and the choreographies of the newly included intro categories.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CanvasElement, ElementAnimation, GroupElement, Page } from '../types'
import { createImage, createLine, createPage, createShape, createText } from '../utils/factory'
import {
  choreograph,
  everyEffect,
  levelOf,
  type ChoreoInput,
  type ChoreoOptions,
  type ChoreoPlan,
} from './choreograph'

const root = join(import.meta.dirname, '..', '..', '..')
const styles: { id: string; category: string }[] = JSON.parse(
  readFileSync(join(root, 'stylepick/data/styles.json'), 'utf8'),
)
const categories = new Map(styles.map((s) => [s.id, s.category]))
const opts: ChoreoOptions = { categoryOf: (id) => categories.get(id) }
const later: ChoreoOptions = { ...opts, registered: everyEffect }

let n = 0
const id = (k: string) => `${k}-${++n}`
const text = (role: string, x: number, y: number, w: number, h: number, more = {}) =>
  createText({ id: id(role), role: role as never, x, y, width: w, height: h, ...more })
const picture = (x: number, y: number, w: number, h: number, more = {}) =>
  createImage({
    id: id('pic'),
    role: 'picture',
    x,
    y,
    width: w,
    height: h,
    src: `asset:${n}.webp`,
    ...more,
  })
const page = (elements: CanvasElement[], extra: Partial<Page> = {}): Page => ({
  ...createPage(),
  id: id('page'),
  elements,
  ...extra,
})
const group = (role: string, children: CanvasElement[], more = {}): GroupElement => {
  const x = Math.min(...children.map((c) => c.x))
  const y = Math.min(...children.map((c) => c.y))
  return {
    id: id(role),
    type: 'group',
    role: role as never,
    x,
    y,
    width: Math.max(...children.map((c) => c.x + c.width)) - x,
    height: Math.max(...children.map((c) => c.y + c.height)) - y,
    rotation: 0,
    opacity: 1,
    children,
    ...more,
  }
}
const effectsOf = (plan: ChoreoPlan, i: number, elId: string): ElementAnimation[] =>
  plan.pages[i]!.elements.get(elId) ?? []
const autoSteps = (plan: ChoreoPlan, i: number) => {
  const steps = [...plan.pages[i]!.elements.entries()].flatMap(([el, list]) =>
    list.filter((a) => a.trigger === 'auto').map((a) => ({ el, a })),
  )
  return steps.sort((x, y) => x.a.order - y.a.order)
}
/** each automatic step's absolute start (delays are relative to the step before) */
const startsOf = (plan: ChoreoPlan, i: number) => {
  let at = 0
  return new Map(autoSteps(plan, i).map((s) => [s.el + ':' + s.a.effect, (at += s.a.delay)]))
}
const startOf = (plan: ChoreoPlan, i: number, elId: string) => {
  let at = 0
  for (const s of autoSteps(plan, i)) {
    at += s.a.delay
    if (s.el === elId) return at
  }
  return undefined
}

/** an app of three screens: home with cards and a tab bar, a detail screen, a cart */
function app(styleIds = ['material']): {
  t: ChoreoInput
  cards: GroupElement[]
  tabs: CanvasElement[]
  status: CanvasElement
  cta: CanvasElement
} {
  const status = text('time', 20, 10, 80, 24, { text: '9:41' })
  const tabs = ['Home', 'Search', 'Cart'].map((w, i) =>
    text('nav', 20 + i * 120, 780, 100, 40, { text: w, link: { page: `s${i ? i + 1 : 1}` } }),
  )
  const cards = ['Harbor Poke', 'Kumo Noodles'].map((w, i) =>
    group('item', [
      createShape({ id: id('card'), x: 20, y: 200 + i * 220, width: 350, height: 200 }),
      text('heading', 40, 220 + i * 220, 300, 40, { text: w }),
      text('body', 40, 270 + i * 220, 300, 60, { text: 'Bowls and broth, 20 minutes away.' }),
    ]),
  )
  const cta = text('cta', 40, 680, 310, 56, { text: 'Checkout' })
  const home = page(
    [status, text('title', 20, 60, 350, 60, { text: 'Hungry?' }), ...cards, ...tabs],
    { id: 's1' },
  )
  const detail = page(
    [
      picture(0, 0, 390, 360),
      text('title', 20, 380, 350, 60, { text: 'Kumo Noodles' }),
      text('body', 20, 460, 350, 120, { text: 'Hand-pulled noodles in a slow pork broth.' }),
      cta,
    ],
    { id: 's2' },
  )
  const cart = page(
    [text('title', 20, 60, 350, 60, { text: 'Your cart' }), text('cta', 40, 680, 310, 56)],
    { id: 's3' },
  )
  return {
    t: {
      id: 'mobile-app-scope-test',
      category: 'mobile-app',
      styles: styleIds,
      width: 390,
      height: 844,
      pages: [home, detail, cart],
    },
    cards,
    tabs,
    status,
    cta,
  }
}

describe('every on-screen design moves (7.13)', () => {
  it('every app, post, poster, infographic, collage, thumbnail and logo is animated; websites keep their gate', () => {
    for (let i = 0; i < 400; i++) {
      expect(levelOf('mobile-app', `mobile-app-${i}`)).toBe('subtle')
      expect(levelOf('logo', `logo-${i}`)).toBe('reveal')
      for (const c of [
        'social-post',
        'banner',
        'invitation',
        'card',
        'announcement',
        'quote',
        'poster',
        'flyer',
        'infographic',
        'photo-collage',
        'youtube-thumbnail',
      ])
        expect(levelOf(c, `${c}-${i}`)).toBe('intro')
    }
    let full = 0
    for (let i = 0; i < 4000; i++) if (levelOf('website', `website-${i}`) === 'full') full++
    expect(full / 4000).toBeCloseTo(0.6, 1)
  })

  it('print and document categories stay still', () => {
    for (const c of [
      'resume',
      'business-card',
      'letterhead',
      'doc',
      'worksheet',
      'planner',
      'calendar',
      'newsletter',
      'brochure',
      'menu',
      'certificate',
      'email',
      'whiteboard',
    ]) {
      expect(levelOf(c, `${c}-1`)).toBe('none')
      const plan = choreograph(
        {
          id: `${c}-scope`,
          category: c,
          styles: ['material'],
          width: 800,
          height: 1100,
          pages: [page([text('title', 40, 40, 700, 80)])],
        },
        opts,
      )
      expect(plan.skip).toBe('print-first')
    }
    expect(levelOf('poster', 'poster-1', ['writable-grid'])).toBe('none')
  })

  it('app buttons, cards, rows and tabs press in every family', () => {
    for (const style of ['material', 'watercolor', 'risograph']) {
      const { t, cards, tabs, cta } = app([style])
      const plan = choreograph(t, opts)
      expect(plan.level).toBe('subtle')
      const pressed = (i: number, elId: string) =>
        effectsOf(plan, i, elId).some((a) => a.effect === 'tap-press' && a.trigger === 'hover')
      for (const c of cards) expect(pressed(0, c.id)).toBe(true)
      for (const tab of tabs) expect(pressed(0, tab.id)).toBe(true)
      expect(pressed(1, cta.id)).toBe(true)
    }
  })

  it('app cards and buttons link to the screen they open', () => {
    const { t, cards, cta } = app()
    const plan = choreograph(t, opts)
    // the card's heading is the detail screen's title
    expect(plan.pages[0]!.links?.get(cards[1]!.id)).toEqual({ page: 's2' })
    // no title matches: the nearest later screen arriving by container transform
    expect(plan.pages[0]!.links?.get(cards[0]!.id)).toEqual({ page: 's2' })
    expect(plan.pages[1]!.transition?.effect).toBe('container-transform')
    // a button opens the next screen
    expect(plan.pages[1]!.links?.get(cta.id)).toEqual({ page: 's3' })
    // links the template has are kept, never replaced
    for (const p of plan.pages) for (const [elId] of p.links ?? []) expect(elId).not.toMatch(/^nav/)
    // the last screen's button has nowhere to go
    expect(plan.pages[2]!.links?.size ?? 0).toBe(0)
  })

  it('app status and tab bars never enter', () => {
    const { t, tabs, status } = app()
    const plan = choreograph(t, opts)
    for (const elId of [status.id, ...tabs.map((x) => x.id)])
      expect(effectsOf(plan, 0, elId).filter((a) => a.trigger === 'auto')).toEqual([])
    for (const p of plan.pages)
      for (const list of p.elements.values())
        for (const a of list.filter((x) => x.trigger === 'auto'))
          expect(a.delay + a.duration).toBeLessThanOrEqual(600)
  })

  it('an intro page has at most two loops and no clicks', () => {
    const t: ChoreoInput = {
      id: 'poster-winter-night-market',
      category: 'poster',
      styles: ['watercolor'],
      tags: ['winter', 'christmas', 'night', 'snow'],
      looks: ['dark-ground'],
      width: 1080,
      height: 1350,
      pages: [
        page([
          picture(0, 0, 1080, 1350, { deco: 'ground' }),
          text('title', 80, 120, 920, 200, { text: 'Winter Night Market' }),
          text('subtitle', 80, 340, 920, 80, { text: 'Lanterns, cocoa and carols' }),
          ...[0, 1, 2, 3].map((k) =>
            createShape({ id: id('star'), x: 100 + k * 200, y: 1000, width: 20, height: 20 }),
          ),
          text('cta', 80, 1200, 400, 80, { text: 'Dec 12' }),
        ]),
      ],
    }
    for (const o of [opts, later]) {
      const plan = choreograph(t, o)
      expect(plan.level).toBe('intro')
      const all = [...plan.pages[0]!.elements.values()].flat()
      expect(all.filter((a) => a.trigger === 'loop').length).toBeLessThanOrEqual(2)
      expect(all.some((a) => a.trigger === 'click')).toBe(false)
    }
  })

  it('a poster reveals its hero, then its type in sequence', () => {
    const hero = picture(0, 0, 1080, 800)
    const title = text('title', 80, 840, 920, 160, { text: 'Harbour Lights Festival' })
    const sub = text('subtitle', 80, 1010, 920, 60, { text: 'Three nights of music by the water' })
    const date = text('date', 80, 1090, 400, 50, { text: '12–14 June' })
    const place = text('location', 560, 1090, 440, 50, { text: 'Pier 4' })
    const cta = text('cta', 80, 1200, 400, 80, { text: 'Get tickets' })
    for (const category of ['poster', 'flyer']) {
      const t: ChoreoInput = {
        id: `${category}-scope-harbour`,
        category,
        styles: ['watercolor'],
        width: 1080,
        height: 1350,
        pages: [page([hero, title, sub, date, place, cta])],
      }
      const plan = choreograph(t, later)
      expect(plan.pages[0]!.content).toBe('poster')
      expect(plan.pages[0]!.hero).toBe(hero.id)
      const s = [hero, title, sub, date, place, cta].map((e) => startOf(plan, 0, e.id)!)
      expect(s[0]).toBe(0)
      for (let k = 2; k < s.length; k++) expect(s[k]! - s[k - 1]!).toBeGreaterThanOrEqual(150)
      expect(s[1]).toBeGreaterThan(s[0]!)
      expect(effectsOf(plan, 0, title.id)[0]!.split).toBe('word')
    }
  })

  it('an infographic builds its data and diagrams in order', () => {
    const els: CanvasElement[] = [text('title', 60, 40, 960, 120, { text: 'Water in numbers' })]
    const figures: CanvasElement[] = []
    for (let k = 0; k < 3; k++) {
      const fig = text('stat', 60, 220 + k * 260, 400, 120, { text: `${(k + 2) * 17}%` })
      figures.push(fig)
      els.push(
        fig,
        text('stat-label', 60, 340 + k * 260, 400, 40, { text: `of homes in region ${k}` }),
        createShape({
          id: id('icon'),
          role: 'icon' as never,
          x: 600,
          y: 230 + k * 260,
          width: 80,
          height: 80,
        }),
      )
    }
    const rule = createLine({ id: id('rule'), x: 60, y: 1000, width: 960, height: 0 })
    els.push(rule)
    const t: ChoreoInput = {
      id: 'infographic-scope-water',
      category: 'infographic',
      styles: ['material'],
      width: 1080,
      height: 1920,
      pages: [page(els)],
    }
    const plan = choreograph(t, later)
    expect(plan.pages[0]!.content).toBe('infographic')
    const starts = figures.map((f) => startOf(plan, 0, f.id)!)
    for (let k = 1; k < starts.length; k++) expect(starts[k]).toBeGreaterThan(starts[k - 1]!)
    for (const f of figures)
      expect(['count-up', 'odometer', 'flip-board']).toContain(effectsOf(plan, 0, f.id)[0]!.effect)
    expect(effectsOf(plan, 0, rule.id)[0]).toBeDefined()
    expect(startOf(plan, 0, rule.id)!).toBeGreaterThan(starts[2]!)
    expect(startsOf(plan, 0).size).toBeGreaterThan(8)
  })

  it("a collage's pieces arrive in sequence before its text", () => {
    const pieces = [
      picture(40, 40, 480, 600),
      picture(560, 40, 480, 300),
      picture(560, 360, 480, 280),
      picture(40, 680, 1000, 500),
    ]
    const title = text('title', 60, 1220, 960, 100, { text: 'Summer in Lisbon' })
    const t: ChoreoInput = {
      id: 'photo-collage-scope-lisbon',
      category: 'photo-collage',
      styles: ['scrapbook-journal'],
      width: 1080,
      height: 1350,
      pages: [page([...pieces, title])],
    }
    const plan = choreograph(t, later)
    expect(plan.pages[0]!.content).toBe('collage')
    const s = pieces.map((p) => startOf(plan, 0, p.id)!)
    for (let k = 1; k < s.length; k++) expect(s[k]! - s[k - 1]!).toBeGreaterThanOrEqual(150)
    expect(startOf(plan, 0, title.id)!).toBeGreaterThanOrEqual(s[3]! + 200)
  })
})
