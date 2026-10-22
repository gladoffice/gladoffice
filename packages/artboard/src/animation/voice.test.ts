// SPDX-License-Identifier: Apache-2.0
// Auto-animate v3 (docs/spec/motion.md, 7.11): voices, page choreographies and variety.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { createImage, createPage, createShape, createText } from '../utils/factory'
import {
  choreograph,
  festiveOf,
  isRegistered,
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
    // ephemera's cards list `deal`, a gallery effect not built yet
    const t = deck(['ticket-stub'], [0, 1, 2, 3].map(content))
    const now = choreograph(t, opts)
    const all = (plan: ChoreoPlan) =>
      plan.pages.flatMap((p) => [...p.elements.values()].flat().map((a) => a.effect as string))
    if (now.family.family !== 'ephemera') return
    expect(all(now)).not.toContain('deal')
    const later = choreograph(t, {
      ...opts,
      registered: (x, kind) => x === 'deal' || isRegistered(x, kind),
    })
    expect(all(later)).toContain('deal')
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
