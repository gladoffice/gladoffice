// SPDX-License-Identifier: Apache-2.0
/** The category tree, facets and uses of the catalogue (docs/spec/stylepick.md section 3). */
import type { Issue } from './validate-design'

export interface Named {
  id: string
  name: Record<string, string>
}
export interface Taxonomy {
  categories: (Named & { children: Named[] })[]
  eras: Named[]
  uses: Named[]
}
export interface TaxonomyStyle {
  id: string
  /** `<level-1 id>/<level-2 id>` */
  category?: string
  era?: string[]
  uses?: string[]
  /** 1 minimal … 5 ornate */
  complexity?: number
}

export function checkTaxonomy(
  t: Taxonomy,
  styles: TaxonomyStyle[],
  langs: readonly string[],
): Issue[] {
  const issues: Issue[] = []
  const err = (where: string, message: string) =>
    issues.push({ level: 'error', where, message: `${where}: ${message}` })
  const named = (kind: string, id: string, n: Named) => {
    for (const l of langs) if (!n.name[l]?.trim()) err(`${kind} ${id}`, `no ${l} name`)
  }
  const leaves = new Map<string, number>()
  for (const c of t.categories) {
    named('category', c.id, c)
    for (const k of c.children) {
      const id = `${c.id}/${k.id}`
      if (leaves.has(id)) err(`category ${id}`, 'duplicate id')
      leaves.set(id, 0)
      named('category', id, k)
    }
  }
  const eras = new Set(t.eras.map((e) => e.id))
  const uses = new Set(t.uses.map((u) => u.id))
  for (const e of t.eras) named('era', e.id, e)
  for (const u of t.uses) named('use', u.id, u)
  for (const s of styles) {
    if (!s.category) err(s.id, 'no category')
    else if (!leaves.has(s.category)) err(s.id, `category ${s.category} is not a level-2 category`)
    else leaves.set(s.category, leaves.get(s.category)! + 1)
    if (!s.era?.length) err(s.id, 'needs at least one era')
    for (const e of s.era ?? []) if (!eras.has(e)) err(s.id, `unknown era ${e}`)
    if (!s.uses?.length) err(s.id, 'needs at least one use')
    for (const u of s.uses ?? []) if (!uses.has(u)) err(s.id, `unknown use ${u}`)
    if (!Number.isInteger(s.complexity) || s.complexity! < 1 || s.complexity! > 5)
      err(s.id, 'complexity must be an integer 1–5')
  }
  for (const [id, count] of leaves)
    if (count < 3) err(id, `${count} style${count === 1 ? '' : 's'} (at least 3)`)
  return issues
}

export type Assignment = Required<Omit<TaxonomyStyle, 'id'>> & { note?: string }

/** Write category, era, uses and complexity onto catalogue styles; lists every problem instead of guessing. */
export function applyAssignments<S extends { id: string }>(
  styles: S[],
  assignments: Record<string, Assignment>,
  t: Taxonomy,
): { styles: (S & Omit<Assignment, 'note'>)[]; problems: string[] } {
  const problems: string[] = []
  const known = new Set(styles.map((s) => s.id))
  for (const id of Object.keys(assignments))
    if (!known.has(id)) problems.push(`${id}: not in the catalogue`)
  const leaves = new Set(t.categories.flatMap((c) => c.children.map((k) => `${c.id}/${k.id}`)))
  const eras = new Set(t.eras.map((e) => e.id))
  const uses = new Set(t.uses.map((u) => u.id))
  const out = styles.map((s) => {
    const a = assignments[s.id]
    if (!a) {
      problems.push(`${s.id}: no assignment`)
      return s as S & Omit<Assignment, 'note'>
    }
    if (!leaves.has(a.category)) problems.push(`${s.id}: unknown category ${a.category}`)
    for (const e of a.era) if (!eras.has(e)) problems.push(`${s.id}: unknown era ${e}`)
    for (const u of a.uses) if (!uses.has(u)) problems.push(`${s.id}: unknown use ${u}`)
    if (!Number.isInteger(a.complexity) || a.complexity < 1 || a.complexity > 5)
      problems.push(`${s.id}: complexity ${a.complexity}`)
    const { category, era, uses: u, complexity } = a
    return { ...s, category, era, uses: u, complexity }
  })
  return { styles: out, problems }
}
