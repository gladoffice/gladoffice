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
import { ROOT, readJson } from '../lib/data'
import { loadItem } from '../lib/items'

const CHOICES = 4
const MAX = 6

export function buildDefaults(root: string): Record<string, Partial<Record<Item, string[]>>> {
  const styles = readJson<(ScoredStyle & { id: string })[]>('data/styles.json', root)
  const pictures = readJson<{ style: string; status: string; palette: { hex: string }[] }[]>(
    'stimuli/manifest.json',
    root,
  )
  const swatch = new Map<string, string[]>()
  for (const p of pictures)
    if (p.status === 'accepted')
      swatch.set(p.style, [...(swatch.get(p.style) ?? []), ...p.palette.map((c) => c.hex)])
  const out: Record<string, Partial<Record<Item, string[]>>> = Object.fromEntries(
    styles.map((s) => [s.id, {}]),
  )
  for (const item of ITEMS) {
    const options = loadItem<unknown>(item, root)
    if (!options) continue
    const ranked = new Map<string, string[]>()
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
      const order = options
        .map((o) => ({ id: o.id, score: score(o), tie: tieBreak(s.id, o.id) }))
        .sort((a, b) => b.score - a.score || a.tie - b.tie)
        .map((x) => x.id)
      ranked.set(s.id, order)
      const chosen = order.slice(0, CHOICES)
      // a style's own colours are always one of its colour choices
      if (item === 'colour') chosen.splice(1, 0, `from-style:${s.id}`)
      out[s.id]![item] = chosen
    }
    // every option belongs to some style: unused options go to the styles they rank best for
    const used = new Set(styles.flatMap((s) => out[s.id]![item]!))
    for (const o of options) {
      if (used.has(o.id)) continue
      const best = styles
        .filter((s) => out[s.id]![item]!.length < MAX)
        .map((s) => ({ s, rank: ranked.get(s.id)!.indexOf(o.id) }))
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
