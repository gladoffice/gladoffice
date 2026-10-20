// SPDX-License-Identifier: Apache-2.0
/**
 * Ornament sets drawn for style groups (Dot delivery), one option per accepted set, suited to the
 * group's level-2 category. Replaces every earlier `set-` option; harvested and code sets stay.
 *
 *   bun tools/items/import-ornaments.ts <unzipped delivery>   (reads out/sets, out/status.jsonl)
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { ORNAMENT_KINDS, type OrnamentValues } from '../../src/items/ornaments'
import type { ItemOption } from '../../src/items/types'
import { ROOT, readJson } from '../lib/data'
import { svgProblems } from '../lib/item-checks'
import { loadItem, writeItem } from '../lib/items'

export interface DrawnSet {
  id: string
  name: string
  pieces: Record<string, { svg: string; aspect: number }>
}

const MAX_BYTES = 4096

/** Accepted sets become options; any problem in a set keeps the whole set out. */
export function importSets(
  sets: DrawnSet[],
  status: Map<string, string>,
  categories: Map<string, string>,
): { options: ItemOption<OrnamentValues>[]; problems: string[] } {
  const options: ItemOption<OrnamentValues>[] = []
  const problems: string[] = []
  for (const set of sets) {
    if (status.get(set.id) !== 'accepted') continue
    const found: string[] = []
    const category = categories.get(set.id)
    if (!category) found.push('unknown group')
    for (const [kind, p] of Object.entries(set.pieces)) {
      if (!(ORNAMENT_KINDS as readonly string[]).includes(kind)) found.push(`unknown kind ${kind}`)
      if (Buffer.byteLength(p.svg) > MAX_BYTES) found.push(`${kind}: over ${MAX_BYTES} bytes`)
      if (!(p.aspect > 0 && Number.isFinite(p.aspect))) found.push(`${kind}: aspect ${p.aspect}`)
      if (/<text|<image/i.test(p.svg)) found.push(`${kind}: text or an image`)
      for (const problem of svgProblems(p.svg)) found.push(`${kind}: ${problem}`)
    }
    if (found.length) {
      problems.push(...found.map((f) => `${set.id}: ${f}`))
      continue
    }
    const pieces = Object.fromEntries(
      ORNAMENT_KINDS.filter((k) => set.pieces[k]).map((k) => [k, set.pieces[k]!]),
    )
    options.push({
      id: `set-${set.id}`,
      name: { en: set.name },
      suits: { categories: [category!] },
      values: { pieces },
    })
  }
  return { options, problems }
}

if (import.meta.main) {
  const out = join(process.argv[2] ?? '.', 'out')
  const sets = readdirSync(join(out, 'sets'))
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(out, 'sets', f), 'utf8')) as DrawnSet)
  const status = new Map(
    readFileSync(join(out, 'status.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as { id: string; status: string })
      .map((r) => [r.id, r.status]),
  )
  // group ids are `<level-1>-<level-2>`; the taxonomy turns them back into category paths
  const categories = new Map(
    readJson<{ categories: { id: string; children: { id: string }[] }[] }>(
      'data/taxonomy.json',
    ).categories.flatMap((c) => c.children.map((k) => [`${c.id}-${k.id}`, `${c.id}/${k.id}`])),
  )
  const { options, problems } = importSets(sets, status, categories)
  for (const p of problems) console.error(p)
  if (problems.length) process.exit(1)
  const kept = (loadItem<OrnamentValues>('ornaments', ROOT) ?? []).filter(
    (o) => !o.id.startsWith('set-'),
  )
  writeItem('ornaments', [...kept, ...options], ROOT)
  console.log(`imported ${options.length} of ${sets.length} sets`)
}
