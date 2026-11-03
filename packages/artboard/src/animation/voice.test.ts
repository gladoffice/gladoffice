// SPDX-License-Identifier: Apache-2.0
// Auto-animate v3 (docs/spec/motion.md, 7.11): voices, page choreographies and variety.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CanvasElement, ElementAnimation, GroupElement, Page } from '../types'
import { createImage, createLine, createPage, createShape, createText } from '../utils/factory'
import { fnv1a } from './random'
import {
  choreograph,
  everyEffect,
  festiveOf,
  logoBudget,
  isRegistered,
  shaderColors,
  textAxes,
  type ChoreoInput,
  type ChoreoOptions,
  type ChoreoPlan,
} from './choreograph'
import EFFECTS from './data/motion-effects.json' with { type: 'json' }
import FAMILIES from './data/families.json' with { type: 'json' }
import { FAMILY_IDS, VOICE_POOLS, familyVoice, specId } from './families'

const root = join(import.meta.dirname, '..', '..', '..')
const styles: { id: string; category: string }[] = JSON.parse(
  readFileSync(join(root, 'stylepick/data/styles.json'), 'utf8'),
)
const categories = new Map(styles.map((s) => [s.id, s.category]))
const opts: ChoreoOptions = { categoryOf: (id) => categories.get(id) }
const rows = (EFFECTS as unknown as { effects: Record<string, unknown> }).effects

const W = 1920
const H = 1080
let n = 0
const id = (k: string) => `${k}-${++n}`
const text = (role: string, x: number, y: number, w: number, h: number, more = {}) =>
  createText({ id: id(role), role: role as never, x, y, width: w, height: h, ...more })
const picture = (x: number, y: number, w: number, h: number) =>
  createImage({ id: id('pic'), role: 'picture', x, y, width: w, height: h, src: `asset:${n}.webp` })
const page = (elements: CanvasElement[], extra: Partial<Page> = {}): Page => ({
  ...createPage(),
  id: id('page'),
  elements,
  ...extra,
})

/** a content page with a title, body text, two pictures and three labelled cards */
const content = (k: number) =>
  page(
    [
      text('title', 110, 80, 1500, 120, { fontSize: 64, text: `A page about thing ${k}` }),
      text('body', 110, 240, 800, 160, { text: 'Some words to read here, a sentence or two.' }),
      picture(1000, 240, 820, 420),
      picture(110, 440, 600, 300),
      ...[0, 1, 2].flatMap((c) => [
        createShape({ id: id('card'), x: 110 + c * 600, y: 800, width: 560, height: 200 }),
        text('label', 130 + c * 600, 820, 500, 40, { text: `Card ${c}` }),
        text('body', 130 + c * 600, 880, 500, 80, { text: 'A line on the card.' }),
      ]),
    ],
    { role: 'content' },
  )

function deck(styleIds: string[], pages: Page[], extra: Partial<ChoreoInput> = {}): ChoreoInput {
  return {
    id: `presentation-v3-${styleIds.join('-')}`,
    category: 'presentation',
    styles: styleIds,
    width: W,
    height: H,
    pages,
    ...extra,
  }
}
const entrances = (plan: ChoreoPlan, i: number): ElementAnimation[] =>
  [...plan.pages[i]!.elements.values()]
    .flat()
    .filter((a) => a.trigger === 'auto' || a.trigger === 'click')

describe('auto-animate v3 voices (7.11)', () => {
  it("every family's voice names effects of the catalogue, and each pool has one that plays now", () => {
    const voices = (FAMILIES as unknown as { voices: Record<string, unknown> }).voices
    expect(Object.keys(voices)).toContain('default')
    for (const family of FAMILY_IDS) {
      const voice = familyVoice({ family, reason: 'member' })
      for (const pool of VOICE_POOLS) {
        const list = voice[pool]
        const kind = pool === 'transitions' || pool === 'section' ? 'transition' : 'element'
        for (const spec of list) {
          const key = kind === 'transition' ? `t:${specId(spec)}` : specId(spec)
          expect(
            rows[key] ?? (specId(spec) === 'cut' ? {} : undefined),
            `${family} ${pool} ${key}`,
          ).toBeDefined()
        }
        if (pool === 'hero' || pool === 'ambient' || !list.length) continue
        expect(
          list.some((spec) => specId(spec) === 'cut' || isRegistered(specId(spec), kind)),
          `${family} ${pool}`,
        ).toBe(true)
      }
    }
  })

  it('a pool pick takes a built entry and walks the pool page by page', () => {
    const t = deck(['gouache-flat'], [0, 1, 2, 3, 4].map(content))
    const plan = choreograph(t, opts)
    const titles = plan.pages.map((p) => {
      const title = t.pages[p.index]!.elements.find((e) => e.role === 'title')!
      return p.elements.get(title.id)![0]!.effect
    })
    for (const e of titles) expect(isRegistered(e, 'element')).toBe(true)
    expect(new Set(titles).size).toBeGreaterThanOrEqual(2)
    for (let i = 1; i < titles.length; i++) expect(titles[i]).not.toBe(titles[i - 1])
  })

  it('an unbuilt pool entry joins once the registry has it', () => {
    // ephemera's cards list `deal`: planned as if it were not built yet, then as it is
    const t = deck(['postage-stamp'], [0, 1, 2, 3].map(content))
    const all = (plan: ChoreoPlan) =>
      plan.pages.flatMap((p) => [...p.elements.values()].flat().map((a) => a.effect as string))
    const before = choreograph(t, {
      ...opts,
      registered: (x, kind) => x !== 'deal' && isRegistered(x, kind),
    })
    expect(before.family.family).toBe('ephemera')
    expect(all(before)).not.toContain('deal')
    expect(all(choreograph(t, opts))).toContain('deal')
  })

  it("at most 35 % of a page's entrances are plain rise or fade", () => {
    for (const s of ['woodcut', 'photo-editorial', 'swiss', 'quiet-luxury', 'flat-vector']) {
      const plan = choreograph(deck([s], [0, 1, 2, 3].map(content)), opts)
      plan.pages.forEach((_, i) => {
        const list = entrances(plan, i)
        const plain = list.filter((a) => a.effect === 'rise' || a.effect === 'fade')
        expect(plain.length, `${s} page ${i}`).toBeLessThanOrEqual(Math.floor(list.length * 0.35))
      })
    }
  })

  it('no two neighbouring pages share an entrance set', () => {
    for (const s of ['woodcut', 'gouache-flat', 'photo-editorial', 'flat-vector']) {
      const plan = choreograph(deck([s], [0, 1, 2, 3, 4].map(content)), opts)
      const sets = plan.pages.map((_, i) =>
        [...new Set(entrances(plan, i).map((a) => a.effect))].sort().join(' '),
      )
      for (let i = 1; i < sets.length; i++) expect(sets[i], `${s} ${i}`).not.toBe(sets[i - 1])
    }
  })

  it('ink wash bleeds ink and chalk writes on every page', () => {
    const ink = choreograph(deck(['ink-wash'], [0, 1, 2].map(content)), opts)
    expect(ink.family.family).toBe('ink-wash')
    ink.pages.forEach((_, i) =>
      expect(entrances(ink, i).filter((a) => a.effect === 'ink-bleed').length).toBeGreaterThan(1),
    )
    const chalk = choreograph(deck(['chalkboard'], [0, 1, 2].map(content)), opts)
    chalk.pages.forEach((_, i) =>
      expect(entrances(chalk, i).some((a) => a.effect === 'chalk-write')).toBe(true),
    )
  })

  it('a right-to-left logo wordmark takes no segmented text effect', () => {
    for (const name of ['مقهى البن', 'בית קפה']) {
      for (const s of ['flat-vector', 'surf-retro', 'neon-sign']) {
        const brand = text('brand', 700, 700, 520, 120, { fontSize: 72, text: name })
        const t: ChoreoInput = {
          id: `logo-rtl-${s}`,
          category: 'logo',
          styles: [s],
          width: 1080,
          height: 1080,
          pages: [
            page([
              createShape({ id: id('mark'), x: 390, y: 200, width: 300, height: 300 }),
              brand,
              text('subtitle', 340, 860, 400, 60, { text: 'قهوة مختصة' }),
            ]),
          ],
        }
        const plan = choreograph(t, opts)
        expect(plan.skip, s).toBeUndefined()
        const a = plan.pages[0]!.elements.get(brand.id)?.[0]
        expect(a, `${s} ${name}`).toBeDefined()
        expect(['text-rise', 'text-blur', 'text-pop', 'typewriter', 'track-in']).not.toContain(
          a!.effect,
        )
      }
    }
  })

  it("a logo takes 2.4 s only when its mark plays the family's signature, else 1.5 s", () => {
    // the mark drawn on (an SVG) or no signature at all: 1.5 s (1.3)
    expect(logoBudget(['draw-on', 'text-rise', 'fade'], 'stamp')).toBe(1500)
    expect(logoBudget(['stamp', 'text-rise', 'fade'], 'fade')).toBe(1500)
    expect(logoBudget(['stamp', 'text-rise', 'fade'], 'stamp')).toBe(2400)
  })

  it('a theatrical deck opens its cover with the curtains', () => {
    const cover = { ...content(0), role: 'title' as const }
    const t = deck(['art-deco'], [cover, content(1), content(2)], { looks: ['theatrical'] })
    const plan = choreograph(t, { ...opts, registered: everyEffect })
    expect(plan.pages[0]!.transition?.effect).toBe('curtains')
  })

  it('right-to-left pages take no segmented text effects', () => {
    const arabic = (k: number) =>
      page([
        text('title', 110, 80, 1500, 120, { fontSize: 64, text: `مائدة على الصباح ${k}` }),
        text('body', 110, 240, 800, 160, {
          text: 'مناقشة أطروحة حول عادات الإفطار المشترك في عمّان',
        }),
        text('label', 110, 440, 400, 40, { text: 'نموذج مناقشة' }),
        picture(1000, 240, 820, 600),
      ])
    for (const s of ['chalkboard', 'gouache-flat', 'woodcut']) {
      const t = deck([s], [0, 1, 2].map(arabic))
      const plan = choreograph(t, opts)
      const segmented = [
        'text-rise',
        'text-blur',
        'text-pop',
        'chalk-write',
        'decode',
        'typewriter',
      ]
      for (const p of plan.pages)
        for (const el of t.pages[p.index]!.elements.filter((e) => e.type === 'text'))
          for (const a of p.elements.get(el.id) ?? [])
            expect(segmented, `${s}: ${a.effect}`).not.toContain(a.effect)
    }
  })

  it('stats count up together and their bars fill with them', () => {
    const stats = page(
      [
        text('title', 110, 80, 1500, 120, { fontSize: 64, text: 'The year in numbers' }),
        ...[0, 1, 2, 3].flatMap((c) => [
          createShape({ id: id('card'), x: 110 + c * 440, y: 400, width: 400, height: 400 }),
          text('stat', 130 + c * 440, 420, 360, 120, { fontSize: 96, text: `${(c + 1) * 120}` }),
          createShape({ id: id('bar'), x: 130 + c * 440, y: 560, width: 300, height: 12 }),
          text('stat-label', 130 + c * 440, 600, 360, 40, { text: 'tonnes' }),
        ]),
      ],
      { role: 'stats' },
    )
    const t = deck(['photo-editorial'], [content(0), stats])
    const plan = choreograph(t, opts)
    const els = t.pages[1]!.elements
    const bars = els.filter((e) => e.id.startsWith('bar'))
    const figures = els.filter((e) => e.role === 'stat')
    const filled = bars.map((b) => plan.pages[1]!.elements.get(b.id)?.[0])
    for (const [k, a] of filled.entries()) {
      if (!a) continue
      expect(a.effect).toBe('progress-fill')
      expect(a.sync).toBe(figures[k]!.id)
    }
    expect(filled.some(Boolean)).toBe(true)
  })

  it('a deck walks its transition rotation', () => {
    const t = deck(['woodcut'], [0, 1, 2, 3, 4, 5].map(content))
    const plan = choreograph(t, opts)
    const effects = plan.pages.slice(1).map((p) => p.transition?.effect)
    for (let i = 1; i < effects.length; i++) expect(effects[i]).not.toBe(effects[i - 1])
    expect(new Set(effects).size).toBeGreaterThanOrEqual(3)
  })

  it('festive and seasonal templates get an ambient loop', () => {
    expect(festiveOf({ tags: ['winter market'] })).toBe('snow')
    expect(festiveOf({ name: 'Birthday party' })).toBe('confetti')
    expect(festiveOf({ tags: ['cherry blossom'] })).toBe('petals')
    expect(festiveOf({ tags: ['harvest'] })).toBe('leaves')
    expect(festiveOf({ tags: ['annual report'] })).toBeNull()
    const cover = page(
      [
        createImage({
          id: 'ground',
          deco: 'ground',
          x: 0,
          y: 0,
          width: W,
          height: H,
          src: 'asset:g.webp',
        }),
        text('title', 110, 400, 1500, 200, { fontSize: 96, text: 'Winter fair' }),
      ],
      { role: 'title' },
    )
    const plan = choreograph(
      deck(['gouache-flat'], [cover, content(1)], { tags: ['winter', 'market'] }),
      opts,
    )
    const loops = [...plan.pages[0]!.elements.values()].flat().filter((a) => a.trigger === 'loop')
    expect(loops.map((a) => [a.effect, a.params?.kind])).toContainEqual(['fall-loop', 'snow'])
  })

  it("v2's work is replanned", () => {
    const t = deck(['woodcut'], [0, 1].map(content))
    const first = choreograph(t, opts)
    // what v2 wrote: element animations and motion version 2
    const pages = t.pages.map((p, i) => ({
      ...p,
      elements: p.elements.map((el) => {
        const list = first.pages[i]!.elements.get(el.id)
        return list ? { ...el, animation: list[0]! } : el
      }),
    }))
    const again = choreograph(
      { ...t, pages, motion: { family: 'relief-print', palette: [], version: 2 } },
      opts,
    )
    expect(again.skip).toBeUndefined()
    expect(again.existing.by).toBe('v2')
    expect(again.motion.version).toBe(3)
  })
})

// ── 7.12: the gallery effects, batch 3 and batch 4 in v3
const groupOf = (children: CanvasElement[], more: Partial<GroupElement> = {}): GroupElement => ({
  id: id('group'),
  type: 'group',
  x: 0,
  y: 0,
  width: W,
  height: H,
  rotation: 0,
  opacity: 1,
  children,
  ...more,
})
/** every animation of a plan with its element */
const written = (plan: ChoreoPlan, t: ChoreoInput) => {
  const els = new Map<string, CanvasElement>()
  const walk = (list: CanvasElement[]) => {
    for (const el of list) {
      els.set(el.id, el)
      if (el.type === 'group') walk(el.children)
    }
  }
  for (const p of t.pages) walk(p.elements)
  return plan.pages.flatMap((pg) =>
    [...pg.elements].flatMap(([key, list]) =>
      list.map((a) => ({ page: pg.index, el: els.get(key)!, a })),
    ),
  )
}
/** a template id whose gate for `effect` opens (fnv1a(id:effect) mod n = 0) */
const opened = (base: string, effect: string, n: number, open = true) => {
  for (let k = 0; ; k++) {
    const x = `${base}-${k}`
    if ((fnv1a(`${x}:${effect}`) % n === 0) === open) return x
  }
}

describe('auto-animate v3 with the gallery effects, batch 3 and batch 4 (7.12)', () => {
  it('group effects play only on groups that have their parts', () => {
    const pages = [0, 1, 2, 3, 4, 5].map((k) =>
      page(
        [
          text('title', 110, 80, 1500, 120, { text: `Parts of the machine ${k}` }),
          groupOf(
            [
              createShape({ id: id('part'), x: 0, y: 0, width: 300, height: 300 }),
              createShape({ id: id('part'), x: 400, y: 0, width: 300, height: 300 }),
              createLine({ id: id('leader'), x: 300, y: 320, width: 200, height: 0 }),
              createText({
                id: id('callout'),
                x: 520,
                y: 300,
                width: 300,
                height: 40,
                text: 'Gear',
              }),
            ],
            { x: 110, y: 300, width: 900, height: 400 },
          ),
          createShape({ id: id('card'), x: 1200, y: 300, width: 500, height: 400 }),
        ],
        { role: 'content' },
      ),
    )
    const t = deck(['material'], pages)
    const plan = choreograph(t, opts)
    expect(plan.family.family).toBe('interface-ui')
    const group = new Set(['radial-stagger', 'explode', 'callout-draw'])
    const all = written(plan, t)
    for (const x of all.filter((x) => group.has(x.a.effect)))
      expect(x.el.type, x.a.effect).toBe('group')
    expect(all.some((x) => group.has(x.a.effect))).toBe(true)
  })

  it('slider-reveal leads on a picture over another of the same box', () => {
    const before = picture(200, 200, 1200, 700)
    const after = picture(200, 200, 1200, 700)
    const t = deck(
      ['photo-editorial'],
      [
        page([text('title', 110, 40, 1500, 120, { text: 'Then and now' }), before, after]),
        content(1),
      ],
    )
    const plan = choreograph(t, opts)
    expect(plan.pages[0]!.elements.get(after.id)![0]!.effect).toBe('slider-reveal')
    expect(plan.pages[0]!.elements.get(before.id)?.[0]?.effect).not.toBe('slider-reveal')
  })

  it('a needle sweeps; a number never does', () => {
    const needle = createShape({
      id: id('needle'),
      name: 'Gauge needle',
      x: 900,
      y: 400,
      width: 8,
      height: 220,
    })
    const stat = text('stat', 110, 400, 400, 160, { text: '42%', fontSize: 120 })
    const t = deck(
      ['blueprint'],
      [content(0), page([text('title', 110, 80, 1500, 120), stat, needle]), content(2)],
    )
    const plan = choreograph(t, opts)
    expect(plan.family.family).toBe('technical')
    const all = written(plan, t)
    expect(all.find((x) => x.el.id === needle.id)?.a.effect).toBe('needle-sweep')
    expect(
      all.filter((x) => x.a.effect === 'needle-sweep').every((x) => x.el.type !== 'text'),
    ).toBe(true)
  })

  it('axis-morph only on a hosted family with the axis, from its narrowest width', () => {
    expect(textAxes(createText({ fontFamily: 'Archivo' }))?.from).toMatch(/^wdth 62, wght \d+$/)
    expect(textAxes(createText({ fontFamily: 'Inter' }))).toBeNull()
    const titled = (font: string) =>
      [0, 1, 2, 3, 4, 5].map((k) =>
        page([text('title', 110, 80, 1500, 120, { text: `Wide type ${k}`, fontFamily: font })], {
          role: 'content',
        }),
      )
    const effects = (font: string) => {
      const t = deck(['swiss'], titled(font))
      return written(choreograph(t, opts), t).filter((x) => x.el.type === 'text')
    }
    const archivo = effects('Archivo').filter((x) => x.a.effect === 'axis-morph')
    expect(archivo.length).toBeGreaterThan(0)
    expect(String(archivo[0]!.a.params?.from)).toMatch(/^wdth 62/)
    expect(effects('Inter').some((x) => x.a.effect === 'axis-morph')).toBe(false)
  })

  it('the emphasis plays once a document, after its target lands', () => {
    const t = deck(
      ['neo-brutalism'],
      [0, 1, 2].map((k) =>
        page([text('title', 110, 80, 1500, 120, { text: `Loud ${k}` })], {
          role: k ? 'content' : 'title',
        }),
      ),
    )
    const plan = choreograph(t, opts)
    const quakes = written(plan, t).filter((x) => x.a.effect === 'quake')
    expect(quakes).toHaveLength(1)
    expect(quakes[0]!.page).toBe(0)
    expect(quakes[0]!.el.role).toBe('title')
    const own = plan.pages[0]!.elements.get(quakes[0]!.el.id)!
    expect(own[0]!.effect).not.toBe('quake')
    expect(quakes[0]!.a.delay).toBeGreaterThan(0)
  })

  it('pictures of fire and lamps flicker', () => {
    const fire = { ...picture(100, 300, 400, 400), name: 'Candle flame' }
    const lamp = { ...picture(600, 300, 400, 400), name: 'Old lantern' }
    const t = deck(
      ['gothic'],
      [page([text('title', 110, 80, 1500, 120), fire, lamp], { role: 'title' }), content(1)],
    )
    const plan = choreograph(t, opts)
    expect(plan.family.family).toBe('dark-gothic')
    const loops = written(plan, t).filter((x) => x.a.trigger === 'loop')
    expect(loops.find((x) => x.el.id === fire.id)?.a.effect).toBe('fire-flicker')
    expect(loops.find((x) => x.el.id === lamp.id)?.a.effect).toBe('lamp-flicker')
  })

  it('one showpiece a document, on its first page, behind the gate', () => {
    const cover = () =>
      page(
        [
          createShape({ id: id('sky'), x: 0, y: 0, width: W, height: H, fill: '#223344' }),
          text('title', 110, 400, 1500, 160, { text: 'Under the northern lights' }),
        ],
        { role: 'title' },
      )
    const pages = () => [cover(), cover(), content(2)]
    const open = {
      ...deck(['cottagecore'], pages()),
      id: opened('presentation-sky', 'shader-bg', 5),
    }
    open.palette = ['#223344', '#F2C14E', '#7FB7BE']
    const plan = choreograph(open, opts)
    expect(plan.family.family).toBe('atmosphere')
    const shaders = written(plan, open).filter((x) => x.a.effect === 'shader-bg')
    expect(shaders).toHaveLength(1)
    expect(shaders[0]!.page).toBe(0)
    expect(shaders[0]!.a.trigger).toBe('loop')
    // a shader background takes the shape's colours and the template's palette
    expect(shaders[0]!.a.params?.colors).toBe('#223344,#f2c14e,#7fb7be')
    const closed = {
      ...deck(['cottagecore'], pages()),
      id: opened('presentation-sky', 'shader-bg', 5, false),
    }
    expect(written(choreograph(closed, opts), closed).some((x) => x.a.effect === 'shader-bg')).toBe(
      false,
    )
  })

  it('a plain ground picture never gets infinite-zoom; it pushes in with ken-burns', () => {
    const ground = () => ({ ...picture(0, 0, W, H), deco: 'ground' as const })
    const cover = () =>
      page([ground(), text('title', 110, 400, 1500, 160, { text: 'Over the wetlands' })], {
        role: 'title',
      })
    const t = {
      ...deck(['photo-aerial'], [cover(), content(1)]),
      id: opened('presentation-aerial', 'infinite-zoom', 3),
    }
    const plan = choreograph(t, opts)
    expect(plan.family.family).toBe('photo-aerial')
    const all = written(plan, t)
    expect(all.some((x) => x.a.effect === 'infinite-zoom')).toBe(false)
    const kb = all.filter((x) => x.a.effect === 'ken-burns' && x.el.type === 'image')
    expect(kb).toHaveLength(1)
    expect(kb[0]!.page).toBe(0)
    expect(kb[0]!.a.trigger).toBe('loop')
  })

  it("a shader background takes the shape's colours and the template's palette", () => {
    const sky = createShape({ fill: '#102030' })
    expect(shaderColors(sky, ['#FFFFFF', '#102030', 'red', '#abcdef', '#000000', '#111111'])).toBe(
      '#102030,#ffffff,#abcdef,#000000',
    )
    // no colour of its own to keep: no shader
    expect(shaderColors(createShape({ fill: 'transparent' }), ['#ffffff'])).toBe('')
  })

  it('websites take scroll pieces where the page has what they need', () => {
    const card = (k: number) =>
      groupOf(
        [createText({ id: id('t'), x: 40, y: 40, width: 600, height: 60, text: `Step ${k}` })],
        { role: 'item', x: 120, y: 100 + k * 420, width: 1200, height: 380 },
      )
    const cards = [0, 1, 2].map(card)
    const shot = () =>
      createImage({
        id: id('shot'),
        x: 100,
        y: 100,
        width: 1240,
        height: 700,
        src: `asset:${n}.webp`,
      })
    const shots = [shot(), shot(), shot()]
    const track = groupOf(
      [0, 1, 2, 3, 4].map((k) =>
        createShape({ id: id('slide'), x: k * 700, y: 0, width: 640, height: 400 }),
      ),
      { x: 0, y: 3200, width: 3500, height: 400 },
    )
    const site: ChoreoInput = {
      id: 'website-v3-pieces',
      category: 'website',
      styles: ['photo-editorial'],
      width: 1440,
      height: 4000,
      pages: [
        page([
          groupOf(cards, { role: 'section', section: 'features', y: 0, width: 1440, height: 1400 }),
          groupOf(shots, {
            role: 'section',
            section: 'gallery',
            y: 1400,
            width: 1440,
            height: 900,
          }),
          track,
        ]),
      ],
    }
    const plan = choreograph(site, { ...opts, level: 'full' })
    const all = written(plan, site)
    const on = (el: CanvasElement) => all.filter((x) => x.el.id === el.id).map((x) => x.a.effect)
    for (const c of cards) expect(on(c)).toContain('sticky-stack')
    expect(on(site.pages[0]!.elements[1]!)).toContain('pin-scrub')
    expect(on(shots[0]!)).not.toContain('scroll-scrub')
    for (const s of shots.slice(1)) expect(on(s)).toEqual(['scroll-scrub'])
    expect(on(track)).toContain('h-scroll')
    for (const x of all.filter((x) => x.a.trigger === 'scroll'))
      expect(x.a.duration).toBeGreaterThan(0)
  })

  it('app screens arrive by container transform, fade through or shared axis; CTAs press', () => {
    const nav = () =>
      createShape({ id: id('nav'), role: 'nav' as never, x: 0, y: 760, width: 390, height: 84 })
    const cta = () => text('cta', 40, 600, 310, 56, { text: 'Continue' })
    const screens = [
      page([text('title', 40, 80, 310, 60), cta()]),
      page([
        createImage({ id: id('hero'), x: 0, y: 0, width: 390, height: 400, src: 'asset:1.webp' }),
        text('title', 40, 420, 310, 60),
        nav(),
      ]),
      page([
        text('title', 40, 80, 310, 60),
        { ...nav(), fill: '#336699' },
        createShape({ id: id('tab'), role: 'nav' as never, x: 20, y: 770, width: 60, height: 60 }),
      ]),
      page([text('title', 40, 80, 310, 60), cta()]),
    ]
    const app: ChoreoInput = {
      id: 'mobile-app-v3-arrivals',
      category: 'mobile-app',
      styles: ['material'],
      width: 390,
      height: 844,
      pages: screens,
    }
    const plan = choreograph(app, { ...opts, level: 'subtle' })
    expect(plan.pages.map((p) => p.transition?.effect)).toEqual([
      'fade',
      'container-transform',
      'fade-through',
      'shared-axis',
    ])
    const presses = written(plan, app).filter((x) => x.a.effect === 'tap-press')
    expect(presses.map((x) => x.el.role)).toEqual(expect.arrayContaining(['cta', 'nav']))
    for (const x of presses) expect(x.a.trigger).toBe('hover')
  })
})
