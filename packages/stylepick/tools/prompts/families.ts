// SPDX-License-Identifier: Apache-2.0
/**
 * bun tools/prompts/families.ts — writes src/prompt/families.ts, the style families of
 * data/styles.json as one shared table (docs/spec/stylepick.md 8.1, Video): a video prompt
 * names the kind of subject that acts by the style's family, without a field in every style's
 * prompt data. prompt-video.test.ts fails when the table is out of date.
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, readJson } from '../lib/data'

/** the table's source text */
export function familiesSource(): string {
  const byFamily = new Map<string, string[]>()
  for (const s of readJson<{ id: string; family: string }[]>('data/styles.json'))
    byFamily.set(s.family, [...(byFamily.get(s.family) ?? []), s.id])
  const rows = [...byFamily]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([family, ids]) => {
      const key = /^[a-z]+$/.test(family) ? family : `'${family}'`
      return `  ${key}:\n    '${ids.sort().join(' ')}',`
    })
  return `// SPDX-License-Identifier: Apache-2.0
// Written by tools/prompts/families.ts from data/styles.json; do not edit by hand.
/** each style family's style ids, space-separated (8.1, Video) */
export const FAMILY_STYLES: Record<string, string> = {
${rows.join('\n')}
}
`
}

if (import.meta.main) writeFileSync(join(ROOT, 'src/prompt/families.ts'), familiesSource())
