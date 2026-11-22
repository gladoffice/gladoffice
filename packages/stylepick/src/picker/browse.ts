// SPDX-License-Identifier: Apache-2.0
/** The picker's functions over one language's browse file (docs/spec/stylepick.md 7.1). */
import { createRng } from '../core/prng'
import { scoreOption } from '../items/score'
import type { Item, ItemOption } from '../items/types'
import { unpackBrowse } from './pack'
import { AXES, type Axis, type BrowseFile, type StyleCard } from './types'

/** The uses each document kind is recommended from (Tom, 2026-10-20); design: any use. */
export const KIND_USES: Record<string, string[]> = {
  deck: ['business', 'education', 'technology', 'nonprofit-public'],
  site: [
    'business',
    'food-drink',
    'fashion-retail',
    'travel-outdoors',
    'real-estate-architecture',
    'culture-arts',
  ],
  app: ['technology', 'wellness-beauty', 'personal'],
  design: [],
}

export interface StyleChoice {
  id: string
  items?: Partial<Record<Item, string>>
}

export interface StyleSession {
  /** two styles' still pictures (`<style>--still`, on any picture site) to choose between, and the temperament axis they differ on */
  round(): { a: string; b: string; axis: Axis }
  choose(side: 'a' | 'b'): void
  done(): boolean
  /** the styles closest to what was chosen, best first */
  result(n: number): string[]
}

const ROUNDS = 6
type Vec = Record<Axis, number>
/** Squared distance: exact on whole-number temperaments, so equal ones really tie (then by id). */
const dist = (a: Vec, b: Vec, skip?: Axis) =>
  AXES.reduce((sum, x) => (x === skip ? sum : sum + (a[x] - b[x]) ** 2), 0)
/** Code-point order: the same on every machine, whatever its locale. */
export const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const byId = (a: { id: string }, b: { id: string }) => cmp(a.id, b.id)

export function browse(file: BrowseFile) {
  const data = unpackBrowse(file)
  const styles = data.styles
  const byStyle = new Map(styles.map((s) => [s.id, s]))
  const zero = Object.fromEntries(AXES.map((a) => [a, 0])) as Vec
  const temperamentOf = (id?: string) => (id && byStyle.get(id)?.facets.temperament) || zero
  const nearest = (pool: StyleCard[], target: Vec, n: number) =>
    [...pool]
      .sort(
        (a, b) =>
          dist(a.facets.temperament, target) - dist(b.facets.temperament, target) || byId(a, b),
      )
      .slice(0, n)
      .map((s) => s.id)

  return {
    lang: data.lang,
    listStyles: () => styles,
    categoryTree: () => data.tree,
    facetDefs: () => data.facets,

    /** 12–24 styles for a document kind (or a use), nearest the current style's temperament. */
    recommend(o: { docKind: string; use?: string; current?: StyleChoice; n: number }): string[] {
      // an unknown use falls back to the kind's; an unknown kind (or 'constructor') to any use
      const knownUse = !!o.use && data.facets.uses.some((u) => u.id === o.use)
      const kindUses = Object.hasOwn(KIND_USES, o.docKind) ? KIND_USES[o.docKind]! : []
      const uses = knownUse ? [o.use!] : kindUses
      const pool = styles.filter(
        (s) =>
          s.id !== o.current?.id && (!uses.length || s.facets.uses.some((u) => uses.includes(u))),
      )
      // without a current style: the pool's own centre
      const centre = o.current
        ? temperamentOf(o.current.id)
        : (Object.fromEntries(
            AXES.map((a) => [
              a,
              pool.reduce((sum, s) => sum + s.facets.temperament[a], 0) / (pool.length || 1),
            ]),
          ) as Vec)
      return nearest(pool, centre, Number.isFinite(o.n) ? Math.min(24, Math.max(12, o.n)) : 12)
    },

    /** Same level-2 category first, then level-1, then the rest; each by temperament distance. */
    similar(id: string, n: number): string[] {
      const self = byStyle.get(id)
      if (!self) return []
      const [l1] = self.category.split('/')
      const rank = (s: StyleCard) =>
        s.category === self.category ? 0 : s.category.startsWith(`${l1}/`) ? 1 : 2
      const t = self.facets.temperament
      return styles
        .filter((s) => s.id !== id)
        .sort(
          (a, b) =>
            rank(a) - rank(b) ||
            dist(a.facets.temperament, t) - dist(b.facets.temperament, t) ||
            byId(a, b),
        )
        .slice(0, n)
        .map((s) => s.id)
    },

    /**
     * An item's options: the current one, the style's own colour, then the rest by fit to the
     * style; with no style, the rest by popularity (the order the browse file lists them in).
     */
    optionsFor(item: Item, current: Partial<StyleChoice> = {}): string[] {
      const self = current.id ? byStyle.get(current.id) : undefined
      const scored = self && { temperament: self.facets.temperament, category: self.category }
      const ranked = scored
        ? [...data.options[item]]
            .map((o) => ({
              id: o.id,
              score: scoreOption(o as unknown as ItemOption<unknown>, scored),
            }))
            .sort((a, b) => b.score - a.score || cmp(a.id, b.id))
            .map((o) => o.id)
        : data.options[item].map((o) => o.id)
      // only options that exist: a known current option, the own colour of a known style
      const own = item === 'colour' && self ? `from-style:${current.id}` : undefined
      const chosen = current.items?.[item]
      const known = chosen && (chosen === own || ranked.includes(chosen)) ? chosen : undefined
      return [...new Set([...[known, own].filter((x): x is string => !!x), ...ranked])]
    },

    optionName(item: Item, id: string): string {
      if (id.startsWith('from-style:')) return data.ownColour
      return data.options[item]?.find((o) => o.id === id)?.name || id
    },

    /**
     * "Not sure?": up to six rounds of two pictures whose styles differ most on the least settled
     * temperament axis and are near the estimate on the others; each choice moves the estimate
     * toward the chosen style. Seeded, so the same choices give the same rounds.
     */
    startSession(seed: number): StyleSession {
      const rng = createRng(seed)
      // each style's own still picture, whatever site it is on
      const still = (s: StyleCard) => s.pictures.find((p) => p.endsWith('--still'))
      const pool = styles.filter(still)
      const estimate = { ...zero }
      const asked = Object.fromEntries(AXES.map((a) => [a, 0])) as Record<Axis, number>
      const used = new Set<string>()
      let rounds = 0
      let shown: [StyleCard, StyleCard] | null = null
      // the axes in a seeded order, so ties go a different way in each session
      const order = rng.shuffle(AXES)
      let current: Axis | null = null
      /**
       * The least-asked axis on which the styles nearest the estimate differ most: the question
       * whose answer tells the most, so any axis can come up.
       */
      const axis = (): Axis => {
        if (current) return current
        const least = Math.min(...AXES.map((a) => asked[a]))
        const near = [...pool]
          .sort(
            (a, b) =>
              dist(a.facets.temperament, estimate) - dist(b.facets.temperament, estimate) ||
              byId(a, b),
          )
          .slice(0, 200)
        const spread = (a: Axis) => {
          const v = near.map((s) => s.facets.temperament[a])
          const mean = v.reduce((x, y) => x + y, 0) / v.length
          return v.reduce((x, y) => x + (y - mean) ** 2, 0)
        }
        current = order
          .filter((a) => asked[a] === least)
          .reduce((best, a) => (spread(a) > spread(best) ? a : best))
        return current
      }
      const pickSide = (ax: Axis, sign: 1 | -1) => {
        const side = pool
          .filter((s) => !used.has(s.id) && s.facets.temperament[ax] * sign >= 1)
          .sort(
            (a, b) =>
              dist(a.facets.temperament, estimate, ax) - dist(b.facets.temperament, estimate, ax) ||
              byId(a, b),
          )
          .slice(0, 5)
        // a side never runs dry in six rounds; if it did, any unused style would do
        const from = side.length ? side : pool.filter((s) => !used.has(s.id))
        return from[rng.int(from.length)]!
      }
      const round = () => {
        if (rounds >= ROUNDS) throw new Error('the session is done')
        if (!shown) {
          const ax = axis()
          shown = [pickSide(ax, -1), pickSide(ax, 1)]
          // which picture shows left is seeded too
          if (rng.next() < 0.5) shown.reverse()
          for (const s of shown) used.add(s.id)
        }
        return { a: still(shown[0])!, b: still(shown[1])!, axis: axis() }
      }
      return {
        round,
        choose(side) {
          if (!shown) round()
          const chosen = shown![side === 'a' ? 0 : 1]
          const ax = axis()
          for (const a of AXES) {
            const pull = a === ax ? 0.6 : 0.2
            estimate[a] += (chosen.facets.temperament[a] - estimate[a]) * pull
          }
          asked[ax]++
          rounds++
          shown = null
          current = null
        },
        done: () => rounds >= ROUNDS,
        result: (n: number) => nearest(pool, estimate, Math.max(0, n)),
      }
    },
  }
}

export type PickerBrowse = ReturnType<typeof browse>
