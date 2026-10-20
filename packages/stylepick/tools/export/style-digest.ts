// SPDX-License-Identifier: Apache-2.0
/**
 * bun tools/export/style-digest.ts — compact style lists for classifying templates with a model,
 * in two steps that each fit a prompt. Written to dist/digest/ (not committed):
 * - categories.md: every level-2 category with its style ids (step 1: pick categories);
 * - <level-1>.md: per level-1 category, each style as `id | name | summary | three keywords`
 *   (step 2: pick styles among the chosen categories).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, readJson } from '../lib/data'
import { loadFragments } from '../lib/fragments'

interface Taxon {
  id: string
  name: { en: string }
  children?: Taxon[]
}
const styles =
  readJson<{ id: string; name: { en: string }; category: string }[]>('data/styles.json')
const keywords = readJson<{ styles: Record<string, string[]> }>('data/keywords/en.json').styles
const tree = readJson<{ categories: Taxon[] }>('data/taxonomy.json').categories
const fragments = loadFragments(ROOT)
const out = join(ROOT, 'dist/digest')
mkdirSync(out, { recursive: true })

const ids = (cat: string) => styles.filter((s) => s.category === cat).map((s) => s.id)
const index = tree
  .flatMap((l1) =>
    (l1.children ?? []).map((l2) => {
      const cat = `${l1.id}/${l2.id}`
      return `- ${cat} (${l1.name.en} / ${l2.name.en}): ${ids(cat).join(', ')}`
    }),
  )
  .join('\n')
writeFileSync(join(out, 'categories.md'), `# Style categories\n\n${index}\n`)

for (const l1 of tree) {
  const lines = styles
    .filter((s) => s.category.startsWith(`${l1.id}/`))
    .map((s) => {
      const summary = fragments.get(`en/style/${s.id}`)?.summary ?? ''
      // keywords that only repeat the name say nothing
      const words = (keywords[s.id] ?? [])
        .filter((k) => k.toLowerCase() !== s.name.en.toLowerCase())
        .slice(0, 3)
      return `${s.id} | ${s.name.en} | ${summary} | ${words.join(', ')}`
    })
  writeFileSync(join(out, `${l1.id}.md`), `# ${l1.name.en}\n\n${lines.join('\n')}\n`)
}
console.log(`wrote dist/digest/: categories.md and ${tree.length} category files`)
