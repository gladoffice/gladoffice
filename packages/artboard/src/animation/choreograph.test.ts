// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { createImage, createPage, createShape, createText } from '../utils/factory'
import { autoAnimate } from './auto'
import {
  applyPlan,
  choreograph,
  everyEffect,
  existingMotion,
  gateHash,
  isRegistered,
  levelOf,
  resolveEffect,
  timeLabel,
  type ChoreoInput,
  type ChoreoOptions,
  type Registered,
} from './choreograph'

const root = join(import.meta.dirname, '..', '..', '..')
const styles: { id: string; category: string }[] = JSON.parse(
  readFileSync(join(root, 'stylepick/data/styles.json'), 'utf8'),
)
const categories = new Map(styles.map((s) => [s.id, s.category]))
const opts: ChoreoOptions = { categoryOf: (id) => categories.get(id) }
const later: ChoreoOptions = { ...opts, registered: everyEffect }
/** the registry as it was before batch 1: the kept effects only (tests that need a fallback) */
const KEPT = new Set([
  'fade',
  'fly-left',
  'fly-right',
  'fly-up',
  'fly-down',
  'zoom',
  'wipe',
  'typewriter',
  'count-up',
  'pulse',
  'spin',
  'grow',
  'teeter',
  'drift',
  'scroll-parallax',
])
const KEPT_TRANSITIONS = new Set([
  'fade',
  'push',
  'zoom',
  'wipe',
  'split',
  'circle',
  'cover',
  'uncover',
  'dissolve',
  'morph',
  'random',
])
const kept: Registered = (x, kind) =>
  isRegistered(x, kind) && (kind === 'transition' ? KEPT_TRANSITIONS : KEPT).has(x)

const W = 1920
const H = 1080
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

/** a five-page deck: cover, content, stats, section, closing */
function deck(styleIds: string[], extra: Partial<ChoreoInput> = {}): ChoreoInput {
  const pages = [
    page(
      [
        createShape({ id: 'ground-0', deco: 'ground', x: 0, y: 0, width: W, height: H }),
        picture(960, 0, 960, 1080),
        text('eyebrow', 110, 200, 700, 30, { fontSize: 22, text: 'SELAM' }),
        text('title', 110, 260, 760, 240, { fontSize: 80, text: 'The Buna\nCeremony' }),
        text('subtitle', 110, 540, 700, 60, { text: 'A deck' }),
        text('footer', 110, 1010, 600, 26, { fontSize: 18, text: 'Footer' }),
        createShape({ id: 'star-0', deco: 'ornament', x: 1800, y: 40, width: 60, height: 60 }),
      ],
      { role: 'title' },
    ),
    page(
      [
        picture(0, 0, 820, 1080),
        text('title', 920, 120, 900, 160, { fontSize: 64, text: 'Where it began' }),
        text('body', 920, 320, 900, 200, { text: 'Some words to read here.' }),
      ],
      { role: 'content' },
    ),
    page(
      [
        text('title', 110, 100, 1600, 120, { fontSize: 64, text: 'Numbers' }),
        text('stat', 110, 400, 400, 160, { fontSize: 120, text: '2,200' }),
        text('stat-label', 110, 580, 400, 40, { text: 'metres' }),
        picture(1100, 300, 700, 600),
      ],
      { role: 'stats' },
    ),
    page(
      [
        picture(0, 0, 1920, 600),
        text('title', 110, 700, 1600, 160, { fontSize: 80, text: 'Part two' }),
      ],
      { role: 'section' },
    ),
    page(
      [
        picture(1000, 0, 920, 1080),
        text('title', 110, 300, 800, 160, { fontSize: 72, text: 'Thank you' }),
        text('label', 1500, 60, 300, 80, { fontSize: 48, text: 'buna' }),
      ],
      { role: 'closing' },
    ),
  ]
  return {
    id: 'presentation-test-deck',
    category: 'presentation',
    styles: styleIds,
    width: W,
    height: H,
    pages,
    ...extra,
  }
}
const all = (plan: ReturnType<typeof choreograph>) =>
  plan.pages.flatMap((p) => [...p.elements.entries()].map(([el, list]) => ({ page: p, el, list })))

describe('auto-animate v2', () => {
  it('the gate gives the same answer for the same template id', () => {
    expect(gateHash('website-a')).toBe(gateHash('website-a'))
    expect(levelOf('website', 'website-a')).toBe(levelOf('website', 'website-a'))
    expect(levelOf('presentation', 'x')).toBe('full')
    expect(levelOf('video', 'x')).toBe('full')
    expect(levelOf('resume', 'x')).toBe('none')
    expect(levelOf('social-post', 'x', ['writable-grid'])).toBe('none')
  })

  it('about 60 % of websites are animated, and every app, post and logo (7.13)', () => {
    const share = (category: string, level: string) => {
      let k = 0
      for (let i = 0; i < 4000; i++) if (levelOf(category, `${category}-${i}`) === level) k++
      return k / 4000
    }
    expect(share('website', 'full')).toBeCloseTo(0.6, 1)
    expect(share('website', 'hover')).toBeCloseTo(0.4, 1)
    expect(share('mobile-app', 'subtle')).toBe(1)
    expect(share('social-post', 'intro')).toBe(1)
    expect(share('logo', 'reveal')).toBe(1)
  })

  it("an effect not registered yet plays as its PowerPoint column's effect", () => {
    expect(resolveEffect('text-rise', 'element', kept)).toMatchObject({
      effect: 'fly-up',
      intended: 'text-rise',
    })
    expect(resolveEffect('scale-in', 'element', kept)).toMatchObject({
      effect: 'zoom',
      params: { from: 0.92 },
    })
    expect(
      resolveEffect({ effect: 'ink-roll', params: { passes: 2 } }, 'element', kept, {
        from: 'right',
      }),
    ).toMatchObject({ effect: 'wipe', params: { from: 'right' } })
    expect(resolveEffect('ken-burns', 'element', kept)).toBeNull()
    expect(resolveEffect('press', 'transition', kept)).toMatchObject({
      effect: 'wipe',
      duration: 1000,
    })
    expect(resolveEffect('push-in', 'camera', kept)).toMatchObject({ effect: 'drift' })
    // an axis effect falls back to a fly from the reading start
    expect(resolveEffect('grid-slide', 'element', kept, { rtl: true })?.effect).toBe('fly-right')
    // once registered, the id itself, with its plan's parameters
    expect(
      resolveEffect({ effect: 'ink-roll', params: { passes: 2 } }, 'element', () => true),
    ).toMatchObject({ effect: 'ink-roll', params: { passes: 2 } })
  })

  it('the choreographer looks the registry up at run time', () => {
    const t = deck(['woodcut'])
    const now = choreograph(t, { ...opts, registered: kept })
    const hero = now.pages[0]!.hero!
    expect(now.pages[0]!.elements.get(hero)![0]!.effect).toBe('wipe')
    const landed = choreograph(t, {
      ...opts,
      registered: (x, kind) => kept(x, kind) || x === 'ink-roll',
    })
    expect(landed.pages[0]!.elements.get(hero)![0]).toMatchObject({ effect: 'ink-roll' })
    expect(now.report.fallbacks['ink-roll']).toBe('wipe')
    expect(landed.report.fallbacks['ink-roll']).toBeUndefined()
  })

  it('auto-animate gives a deck a palette of three to eight personality effects', () => {
    const structure = new Set(['rise', 'fade', 'count-up', 'draw-on', 'route-draw', 'chart-grow'])
    for (const s of ['woodcut', 'gouache-flat', 'risograph', 'chalkboard', 'photo-editorial']) {
      const plan = choreograph(deck([s]), later)
      const personality = plan.motion.palette!.filter((x) => !structure.has(x))
      expect(personality.length, s).toBeGreaterThanOrEqual(3)
      expect(personality.length, s).toBeLessThanOrEqual(8)
      expect(plan.motion).toMatchObject({ family: plan.family.family, version: 3 })
    }
  })

  it("the family's signature appears on several elements of a page", () => {
    const t = deck(['gouache-flat'])
    t.pages[1]!.elements.push(
      picture(920, 600, 400, 300),
      createShape({ id: 'card-a', x: 1400, y: 600, width: 400, height: 300 }),
      text('label', 1420, 620, 360, 40, { text: 'On a card' }),
    )
    const plan = choreograph(t, opts)
    expect(plan.pages.every((p) => p.signature)).toBe(true)
    const content = plan.pages[1]!
    const uses = [...content.elements.values()].filter((l) => l[0]!.effect === 'brush-reveal')
    expect(uses.length).toBeGreaterThanOrEqual(2)
  })

  it('no two adjacent pages share a fingerprint', () => {
    for (const s of ['woodcut', 'gouache-flat', 'swiss', 'photo-editorial']) {
      const plan = choreograph(deck([s]), later)
      for (let i = 1; i < plan.pages.length; i++) {
        const a = plan.pages[i - 1]!.fingerprint
        const b = plan.pages[i]!.fingerprint
        expect(a.filter((x, k) => x !== b[k]).length, `${s} page ${i}`).toBeGreaterThanOrEqual(2)
      }
    }
  })

  it('auto-animate v2 never animates backgrounds, footers or ornaments', () => {
    const t = deck(['woodcut'])
    const plan = choreograph(t, later)
    const ids = new Set(all(plan).map((x) => x.el))
    expect(ids.has('ground-0')).toBe(false)
    expect(ids.has('star-0')).toBe(false)
    const footer = t.pages[0]!.elements.find((e) => e.role === 'footer')!
    expect(ids.has(footer.id)).toBe(false)
  })

  it('a deck plays its family: transitions, the cover from black, the closing accent', () => {
    const t = deck(['woodcut'])
    const plan = choreograph(t, later)
    expect(plan.palette).toMatchObject({ S: 'ink-roll', X: 'press', X2: 'push' })
    // the cover from black; the others from the family's rotation and section pools (7.11)
    const effects = plan.pages.map((p) => p.transition?.effect)
    expect(effects[0]).toBe('fade')
    for (const e of effects.slice(1)) expect(['press', 'push', 'plate-slide']).toContain(e)
    expect(effects[3]).toBe('press')
    // neighbours never repeat a transition: the closing page takes the next one
    expect(effects[4]).not.toBe(effects[3])
    expect(plan.pages[0]!.transition).toEqual({ effect: 'fade', duration: 900 })
    // the title waits for the first third of the cover's signature
    const cover = plan.pages[0]!
    const title = t.pages[0]!.elements.find((e) => e.role === 'title')!
    expect(cover.elements.get(cover.hero!)![0]).toMatchObject({
      effect: 'ink-roll',
      duration: 1800,
    })
    expect(['text-rise', 'track-in', 'wipe']).toContain(cover.elements.get(title.id)![0]!.effect)
    // the deck's one stamp: the closing page's short label
    const closing = plan.pages[4]!
    expect(
      [...closing.elements.values()].filter((l) => (l[0]!.effect as string) === 'stamp'),
    ).toHaveLength(1)
    // directional signatures alternate sides from page to page
    expect(plan.pages[1]!.fingerprint[3]).not.toBe(plan.pages[0]!.fingerprint[3])
  })

  it('a kinetic-type deck pops its multiword titles letter by letter', () => {
    const t = deck(['kinetic-type'])
    const plan = choreograph(t, later)
    for (const index of [0, 1]) {
      const title = t.pages[index]!.elements.find((e) => e.role === 'title')!
      expect(plan.pages[index]!.elements.get(title.id)![0], `page ${index}`).toMatchObject({
        effect: 'text-pop',
        split: 'grapheme',
      })
    }
  })

  it("a soft-utility-ui deck's cards enter with the gentle squash-pop", () => {
    const cardOf = (k: number) => ({
      id: `card-${k}`,
      type: 'group' as const,
      x: 960 + k * 300,
      y: 600,
      width: 260,
      height: 300,
      rotation: 0,
      opacity: 1,
      children: [
        createShape({ id: `card-bg-${k}`, x: 960 + k * 300, y: 600, width: 260, height: 300 }),
        text('body', 980 + k * 300, 620, 220, 80, { text: `Steps ${k}` }),
      ],
    })
    const t = deck(['soft-utility-ui'])
    t.pages[1]!.elements.push(cardOf(0), cardOf(1))
    const plan = choreograph(t, later)
    for (const k of [0, 1])
      expect(plan.pages[1]!.elements.get(`card-${k}`)?.[0], `card ${k}`).toMatchObject({
        effect: 'squash-pop',
        params: { k: 0.04 },
      })
  })

  it("a time label sets the page's time", () => {
    expect(timeLabel('0–4초 | 예시 시간')).toEqual([0, 4])
    expect(timeLabel('00:00-00:10')).toEqual([0, 10])
    expect(timeLabel('4-8 s')).toEqual([4, 8])
    expect(timeLabel('2019–2026')).toBeNull()
    const pages = ['0–4초', '4–8초', '8–12초'].map((label) =>
      page([
        text('label', 100, 60, 400, 40, { text: label }),
        text('title', 100, 300, 1600, 200, { fontSize: 80, text: '공간 프로젝트의 질문' }),
        picture(1200, 500, 650, 433),
      ]),
    )
    const t: ChoreoInput = {
      id: 'video-labels',
      category: 'video',
      styles: ['chalkboard'],
      width: W,
      height: H,
      pages,
    }
    const plan = choreograph(t, opts)
    // a page's time is its slot less its incoming transition; the last holds a second more
    expect(plan.pages.map((p) => p.advanceAfter! + (p.transition?.duration ?? 0))).toEqual([
      4000, 4000, 5000,
    ])
    // the sequence ends within 45 % of the page's time
    for (const p of plan.pages) {
      let at = 0
      let end = 0
      for (const a of [...p.elements.values()]
        .map((l) => l[0]!)
        .sort((x, y) => x.order - y.order)) {
        at += a.delay
        end = Math.max(end, at + a.duration)
      }
      expect(end).toBeLessThanOrEqual(p.advanceAfter! * 0.45 + 1)
    }
    // labels that do not follow each other are ignored
    const broken = { ...t, pages: [pages[0]!, pages[2]!] }
    expect(choreograph(broken, opts).report.notes).toContain('time labels disagree: ignored')
  })

  it('placeholder transitions are replaced and hand-set ones kept', () => {
    const uniform = deck(['woodcut'])
    for (const p of uniform.pages) p.transition = { effect: 'fade', duration: 550 }
    expect(existingMotion(uniform).keepTransition.every((k) => !k)).toBe(true)
    expect(choreograph(uniform, later).pages[1]!.transition?.effect).toBe('press')
    const varied = deck(['woodcut'])
    varied.pages.forEach(
      (p, i) => (p.transition = { effect: i % 2 ? 'push' : 'cover', duration: 640 }),
    )
    const plan = choreograph(varied, later)
    expect(plan.pages.every((p) => p.transition === undefined)).toBe(true)
  })

  it("auto-animate v2 skips hand-made animations and replans v1's", () => {
    const t = deck(['woodcut'])
    const v1 = {
      ...t,
      pages: t.pages.map((p, i) =>
        autoAnimate(p, 'presentation', { width: W, height: H }, i, t.pages[i - 1]),
      ),
    }
    expect(existingMotion(v1)).toMatchObject({ by: 'v1', handMade: false })
    const plan = choreograph(v1, later)
    expect(plan.skip).toBeUndefined()
    // v1's transitions are its own and are replaced
    expect(plan.pages[1]!.transition?.effect).toBe('press')
    const hand = structuredClone(v1)
    const title = hand.pages[0]!.elements.find((e) => e.role === 'title')!
    title.animation = { effect: 'spin', duration: 900, delay: 0, trigger: 'auto', order: 0 }
    expect(existingMotion(hand).handMade).toBe(true)
    expect(choreograph(hand, later).skip).toBe('hand-made')
  })

  it('auto-animate output is identical on two runs', () => {
    for (const s of ['woodcut', 'collage', 'photo-editorial']) {
      const t = deck([s])
      const a = choreograph(t, opts)
      const b = choreograph(structuredClone(t), opts)
      const plain = (p: typeof a) =>
        JSON.stringify(p, (_k, v) => (v instanceof Map ? [...v.entries()] : v))
      expect(plain(a)).toBe(plain(b))
      // written and planned again, the plan writes the same document
      const once = applyPlan(t, a)
      const twice = applyPlan(once, choreograph(once, opts))
      expect(twice).toEqual(once)
    }
  })

  it('a website plays its hero and never its footer; apps are quiet', () => {
    const footer = {
      ...createPage(),
      id: 'site',
      elements: [
        {
          id: 'hero',
          type: 'group' as const,
          role: 'section' as const,
          section: 'hero' as const,
          x: 0,
          y: 0,
          width: 1440,
          height: 800,
          rotation: 0,
          opacity: 1,
          children: [
            picture(0, 0, 1440, 790),
            text('title', 100, 200, 800, 200, { fontSize: 72, text: 'Print fair' }),
          ],
        },
        {
          id: 'foot',
          type: 'group' as const,
          role: 'section' as const,
          section: 'footer' as const,
          x: 0,
          y: 800,
          width: 1440,
          height: 200,
          rotation: 0,
          opacity: 1,
          children: [text('contact', 100, 40, 400, 40, { text: 'hello@example.org' })],
        },
      ],
    }
    const t: ChoreoInput = {
      id: 'website-test',
      category: 'website',
      styles: ['risograph'],
      width: 1440,
      height: 1000,
      pages: [footer],
    }
    const plan = choreograph(t, { ...later, level: 'full', parallax: true })
    const fx = plan.pages[0]!.elements
    const hero = plan.pages[0]!.hero!
    expect(fx.get(hero)!.map((a: ElementAnimation) => a.effect)).toEqual([
      'plate-register',
      'scroll-parallax',
    ])
    const contact = (footer.elements[1] as { children: CanvasElement[] }).children[0]!
    expect(fx.has(contact.id)).toBe(false)
    expect(plan.pages[0]!.transition).toBeUndefined()
    const app = choreograph(
      { ...t, id: 'mobile-app-test', category: 'mobile-app' },
      { ...later, level: 'subtle' },
    )
    for (const [, list] of app.pages[0]!.elements)
      for (const a of list) expect(a.duration).toBeLessThanOrEqual(600)
  })

  it("a nav group's links take hover-underline, not the group or its brand (6.2)", () => {
    const brand = text('brand', 20, 10, 200, 40, { text: 'Aangan' })
    const links = ['Fair', 'Artists', 'Visit'].map((w, i) =>
      text('label', 600 + i * 200, 10, 160, 40, { text: w }),
    )
    const nav = {
      id: 'nav',
      type: 'group' as const,
      role: 'nav' as const,
      x: 0,
      y: 0,
      width: 1440,
      height: 60,
      rotation: 0,
      opacity: 1,
      children: [brand, ...links],
    }
    const t: ChoreoInput = {
      id: 'website-test-nav',
      category: 'website',
      styles: ['risograph'],
      width: 1440,
      height: 1000,
      pages: [page([nav, picture(0, 80, 1440, 700)])],
    }
    const fx = choreograph(t, { ...later, level: 'full' }).pages[0]!.elements
    const hovers = (id: string) =>
      (fx.get(id) ?? []).filter((a) => a.trigger === 'hover').map((a) => a.effect)
    expect(hovers(nav.id)).toEqual([])
    expect(hovers(brand.id)).toEqual([])
    for (const l of links) expect(hovers(l.id)).toEqual(['hover-underline'])
  })

  it('a nav link with a nav state takes no hover underline (docs/spec/motion.md, 9.30)', () => {
    const plain = text('nav', 600, 10, 160, 40, { text: 'Fair' })
    const stated = text('nav', 800, 10, 160, 40, {
      text: 'Visit',
      navState: { style: 'pill', active: true },
    })
    const t: ChoreoInput = {
      id: 'website-test-nav-state',
      category: 'website',
      styles: ['risograph'],
      width: 1440,
      height: 1000,
      pages: [page([plain, stated, picture(0, 80, 1440, 700)])],
    }
    const fx = choreograph(t, { ...later, level: 'full' }).pages[0]!.elements
    const hovers = (id: string) =>
      (fx.get(id) ?? []).filter((a) => a.trigger === 'hover').map((a) => a.effect)
    expect(hovers(plain.id)).toEqual(['hover-underline'])
    expect(hovers(stated.id)).toEqual([])
  })

  it('the choreographer lifts only large cards (docs/spec/motion.md, 9.31)', () => {
    const card = (id: string, x: number, w: number, h: number) => ({
      id,
      type: 'group' as const,
      role: 'item' as const,
      x,
      y: 900,
      width: w,
      height: h,
      rotation: 0,
      opacity: 1,
      children: [text('title', x + 10, 910, w - 20, 40, { text: 'Tier' })],
    })
    const big = card('big', 40, 360, 420)
    const small = card('small', 500, 180, 120)
    const t: ChoreoInput = {
      id: 'website-test-cards',
      category: 'website',
      styles: ['risograph'],
      width: 1440,
      height: 1600,
      pages: [page([picture(0, 80, 1440, 700), big, small])],
    }
    const fx = choreograph(t, { ...later, level: 'full' }).pages[0]!.elements
    const hover = (id: string) => (fx.get(id) ?? []).filter((a) => a.trigger === 'hover')
    expect(hover('big').map((a) => a.effect)).toEqual([
      expect.stringMatching(/^hover-(lift|tilt)$/),
    ])
    expect(hover('big')[0]!.params?.distance).toBeUndefined()
    expect(hover('small').map((a) => [a.effect, a.params?.distance])).toEqual([['hover-lift', 0]])
  })

  it("a website's scroll fade goes to a hero decoration, never the hero picture or the title", () => {
    const faded = (els: () => CanvasElement[]) => {
      const hits: string[] = []
      for (let i = 0; i < 24; i++) {
        const t: ChoreoInput = {
          id: `website-test-fade-${i}`,
          category: 'website',
          styles: ['risograph'],
          width: 1440,
          height: 1000,
          pages: [page(els())],
        }
        for (const [el, list] of choreograph(t, { ...later, level: 'full' }).pages[0]!.elements)
          if (list.some((a) => a.effect === 'scroll-fade')) hits.push(el)
      }
      return hits
    }
    const content = () => [
      createShape({ id: 'ground', deco: 'ground', x: 0, y: 0, width: 1440, height: 800 }),
      picture(0, 0, 1440, 790),
      text('title', 100, 200, 800, 200, { fontSize: 72, text: 'Print fair' }),
    ]
    // without a decoration nothing fades: not the picture, not the title, not the ground
    expect(faded(content)).toEqual([])
    const withBlob = faded(() => [
      ...content(),
      createShape({ id: 'blob', deco: 'accent', x: 900, y: 100, width: 400, height: 400 }),
      createShape({ id: 'dot', deco: 'ornament', x: 80, y: 80, width: 40, height: 40 }),
    ])
    // the largest decoration, for about half the sites (the piece's gate)
    expect(withBlob.length).toBeGreaterThan(0)
    expect(new Set(withBlob)).toEqual(new Set(['blob']))
  })

  it('a neo-brutal website marquees its widest one-line band (docs/spec/motion.md, 9.11)', () => {
    const band = text('label', 0, 820, 1440, 60, { text: 'OPEN LATE · NEW DROPS · OPEN LATE' })
    const sentence = text('caption', 0, 900, 1440, 40, { text: 'We print on Fridays.' })
    const t: ChoreoInput = {
      id: 'website-test-brutal',
      category: 'website',
      styles: ['neo-brutalism'],
      width: 1440,
      height: 1000,
      pages: [
        page([
          picture(0, 0, 1440, 800),
          text('title', 100, 200, 800, 200, { fontSize: 72, text: 'Print fair' }),
          band,
          sentence,
        ]),
      ],
    }
    const plan = choreograph(t, { ...later, level: 'full' })
    const loops = [...plan.pages[0]!.elements.entries()].flatMap(([el, list]) =>
      list.filter((a) => a.trigger === 'loop').map((a) => [el, a.effect]),
    )
    expect(loops).toEqual([[band.id, 'marquee']])
  })
})

describe('layered scenes take depth parallax (docs/spec/motion.md, 7.14)', () => {
  /** six pages: a cover, content and section over full-bleed photos, a picture page, closing */
  function scenes(category: string): { t: ChoreoInput; cut: string } {
    const over = (role: string, words: string) =>
      text(role, 140, 640, 900, 160, { fontSize: 72, text: words })
    const cutout = picture(700, 200, 500, 800)
    const pages = [
      page([picture(0, 0, W, H), over('title', 'The harbour')], { role: 'title' }),
      page([picture(0, 0, W, H), over('title', 'Where it began')], { role: 'content' }),
      page([picture(0, 0, W, H), cutout, over('title', 'Part two')], { role: 'section' }),
      page(
        [text('title', 110, 100, 1600, 120, { text: 'Numbers' }), picture(1100, 300, 700, 600)],
        { role: 'content' },
      ),
      page([picture(0, 0, W, H), over('caption', 'The quay at dawn')], { role: 'picture' }),
      page([text('title', 110, 300, 800, 160, { text: 'Thank you' })], { role: 'closing' }),
    ]
    return {
      t: {
        id: `${category}-test-scenes`,
        category,
        styles: ['woodcut'],
        width: W,
        height: H,
        pages,
      },
      cut: cutout.src.replace(/^asset:/, ''),
    }
  }
  const cameras = (plan: ReturnType<typeof choreograph>) =>
    plan.pages.map((p) => p.camera?.move ?? '-')

  it('a deck takes depth parallax on one or two scene pages, cover first', () => {
    const { t, cut } = scenes('presentation')
    const plan = choreograph(t, { ...later, cutout: (src) => src === cut })
    expect(cameras(plan)).toEqual(['depth-parallax', '-', 'depth-parallax', '-', 'push-in', '-'])
    // the cover: the photo far, the title near; the section: the 2.5D pair, its title near
    const [p0, , p2] = plan.pages
    const cover = t.pages[0]!.elements
    expect(p0!.depth).toEqual(
      new Map([
        [cover[0]!.id, -1],
        [cover[1]!.id, 0.3],
      ]),
    )
    const section = t.pages[2]!.elements
    expect([...p2!.depth.values()]).toEqual([0.5, -0.6, 0.3])
    expect(p2!.depth.get(section[1]!.id)).toBe(0.5)
    expect(plan.depthMotion).toEqual({ intended: true, written: true })
  })

  it('presentations take it only on camera pages; videos on any page', () => {
    const { t } = scenes('presentation')
    // without the cut-out the gate decides; force it open with a parallax family's style
    const lone = { ...t, pages: t.pages.slice(1, 2), styles: ['photo-editorial'] }
    expect(cameras(choreograph(lone, later))).toEqual(['-'])
    const video = { ...lone, id: 'video-test-scenes', category: 'video' }
    expect(cameras(choreograph(video, later))).toEqual(['depth-parallax'])
  })

  it('a four-page deck takes one scene page', () => {
    const { t, cut } = scenes('presentation')
    const short = { ...t, pages: t.pages.slice(0, 4) }
    const plan = choreograph(short, { ...later, cutout: (src) => src === cut })
    expect(cameras(plan).filter((m) => m === 'depth-parallax')).toHaveLength(1)
    expect(plan.pages[0]!.camera?.move).toBe('depth-parallax')
  })
})
