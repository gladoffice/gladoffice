// SPDX-License-Identifier: Apache-2.0
/**
 * bun tools/items/build-defaults.ts — data/defaults.json: for every style and every item
 * library, the default option first and two to five alternatives (docs/spec/stylepick.md 4.3).
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { colourCloseness, scoreOption, tieBreak, type ScoredStyle } from '../../src/items/score'
import type { ColourValues } from '../../src/items/colour'
import { ITEMS, type Item } from '../../src/items/types'
import { definitionSwatch, styleSwatches } from '../lib/colour'
import { NEVER_HUES } from '@gladoffice/artboard/agent/style-never'
import { ROOT, readJson } from '../lib/data'
import { loadItem } from '../lib/items'
import { breaks, readNever, type StyleNever } from '../lib/never'

const CHOICES = 4
const MAX = 6

/**
 * No option may be the default of more than `cap` styles: while one is, the styles that lose
 * least by moving (smallest gap to their next choice) take their next choice instead.
 * Deterministic: ties break by style id.
 */
function balance(
  ids: string[],
  ranked: Map<string, string[]>,
  scores: Map<string, Map<string, number>>,
  cap: number,
) {
  for (let round = 0; round < 50; round++) {
    const byDefault = new Map<string, string[]>()
    for (const id of ids) {
      const first = ranked.get(id)![0]!
      byDefault.set(first, [...(byDefault.get(first) ?? []), id])
    }
    const over = [...byDefault].filter(([, styles]) => styles.length > cap)
    if (!over.length) return
    for (const [option, styles] of over) {
      const full = new Set([...byDefault].filter(([, s]) => s.length >= cap).map(([o]) => o))
      const gap = (id: string) => {
        const order = ranked.get(id)!
        const next = order.find((o, i) => i > 0 && !full.has(o))
        return next ? scores.get(id)!.get(option)! - scores.get(id)!.get(next)! : Infinity
      }
      const movers = styles
        .map((id) => ({ id, gap: gap(id) }))
        .filter((m) => m.gap !== Infinity)
        .sort((a, b) => a.gap - b.gap || (a.id < b.id ? -1 : 1))
        .slice(0, styles.length - cap)
      for (const { id } of movers) {
        const order = ranked.get(id)!
        const next = order.find((o, i) => i > 0 && !full.has(o))!
        ranked.set(id, [next, ...order.filter((o) => o !== next)])
      }
    }
  }
}

/** data/default-overrides.json: per style and item, the reviewed option that goes first. */
/** Per style and item: the reviewed default, and optionally the alternatives that follow it. */
export type Overrides = Record<
  string,
  Partial<Record<Item, { to: string; alts?: string[]; why: string }>>
>

export function buildDefaults(
  root: string,
  overrides: Overrides = readJson<{ overrides: Overrides }>('data/default-overrides.json', root)
    .overrides,
  never: Record<string, StyleNever> = readNever(root),
): Record<string, Partial<Record<Item, string[]>>> {
  const styles = readJson<(ScoredStyle & { id: string })[]>('data/styles.json', root)
  // a style's own colours for ranking colour options: its definition's swatch, else its pictures'
  const pictures = styleSwatches(root)
  const swatch = new Map(
    styles.map((s) => [s.id, definitionSwatch(s.id, root) ?? pictures.get(s.id) ?? []]),
  )
  const out: Record<string, Partial<Record<Item, string[]>>> = Object.fromEntries(
    styles.map((s) => [s.id, {}]),
  )
  for (const item of ITEMS) {
    const options = loadItem<unknown>(item, root)
    if (!options) continue
    const ranked = new Map<string, string[]>()
    const scores = new Map<string, Map<string, number>>()
    for (const s of styles) {
      const own = swatch.get(s.id) ?? []
      const score = (o: (typeof options)[number]) => {
        let v = scoreOption(o, s)
        if (item === 'colour') {
          const c = (o.values as ColourValues).light
          v += colourCloseness([c.ground, c.primary, c.accent, c.text], own)
        }
        return v
      }
      // what the style never uses is never ranked (4.5), and the greys only where every hue is out:
      // elsewhere they push out palettes that fit better
      const greyOnly = NEVER_HUES.every((hue) => never[s.id]?.hues?.includes(hue))
      const scored = options
        .filter((o) => !breaks(item, o, never[s.id]))
        .filter((o) => greyOnly || item !== 'colour' || !o.id.startsWith('neutral-'))
        .map((o) => ({ id: o.id, score: score(o), tie: tieBreak(s.id, o.id) }))
        .sort((a, b) => b.score - a.score || a.tie - b.tie)
      ranked.set(
        s.id,
        scored.map((x) => x.id),
      )
      scores.set(s.id, new Map(scored.map((x) => [x.id, x.score])))
    }
    balance(
      styles.map((s) => s.id),
      ranked,
      scores,
      Math.floor(styles.length / 4),
    )
    for (const s of styles) {
      const chosen = ranked.get(s.id)!.slice(0, CHOICES)
      // a style's own colours are its default colours
      if (item === 'colour') chosen.unshift(`from-style:${s.id}`)
      out[s.id]![item] = chosen
    }
    // reviewed overrides go first (the scoring cannot read a style's definition), before the
    // unused options are placed, so no option is pushed out of every list
    for (const s of styles) {
      const o = overrides[s.id]?.[item]
      if (!o) continue
      const first = [o.to, ...(o.alts ?? [])]
      const list = out[s.id]![item]!
      out[s.id]![item] = [...first, ...list.filter((x) => !first.includes(x))].slice(0, CHOICES)
    }
    // every option belongs to some style: unused options go to the styles they rank best for
    const used = new Set(styles.flatMap((s) => out[s.id]![item]!))
    for (const o of options) {
      if (used.has(o.id)) continue
      const best = styles
        .filter((s) => out[s.id]![item]!.length < MAX)
        .map((s) => ({ s, rank: ranked.get(s.id)!.indexOf(o.id) }))
        .filter((x) => x.rank >= 0)
        .sort((a, b) => a.rank - b.rank || (a.s.id < b.s.id ? -1 : 1))[0]
      if (best) {
        out[best.s.id]![item]!.push(o.id)
        used.add(o.id)
      }
    }
  }
  return out
}

if (import.meta.main) {
  writeFileSync(join(ROOT, 'data/defaults.json'), JSON.stringify(buildDefaults(ROOT)) + '\n')
  console.log('wrote data/defaults.json')
}
