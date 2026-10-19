// SPDX-License-Identifier: Apache-2.0
/** bun tools/taxonomy-report.ts > catalogue.md — the catalogue by family, for drafting and reviewing the taxonomy. */
import { ROOT, readJson } from './lib/data'
import { loadFragments } from './lib/fragments'

interface Style {
  id: string
  family: string
  category?: string
  name: { en: string; zh: string }
}

const styles = readJson<Style[]>('data/styles.json')
const fragments = loadFragments(ROOT)
const groups = new Map<string, Style[]>()
for (const s of styles) {
  const key = process.argv.includes('--by-category') ? (s.category ?? '(none)') : s.family
  groups.set(key, [...(groups.get(key) ?? []), s])
}
for (const [key, list] of [...groups].sort(([a], [b]) => (a < b ? -1 : 1))) {
  console.log(`\n## ${key} (${list.length})`)
  for (const s of list)
    console.log(
      `- ${s.id} — ${s.name.en} — ${s.name.zh} — ${fragments.get(`en/style/${s.id}`)?.summary ?? ''}`,
    )
}
