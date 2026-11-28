// SPDX-License-Identifier: MIT
// A template's pages as the reader keeps them (docs/spec/editors/design.md, The .glad file,
// Strict fields): the pages and elements of a template hold only the fields the model knows,
// or the reader refuses the design made from it. Asks the reader's own `strayField`, as
// `checkDesign` does for a saved design, and prints one line per field (the first five of a
// template, then a count). Exits 1 when there is one.
// usage: bun tools/stray-fields-check.ts [ids...]
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dropStrays, strayField } from '@gladoffice/artboard/export/glad-strict'
import type { Template } from '@gladoffice/artboard/types'

const TEMPLATES_DIR = fileURLToPath(new URL('../templates', import.meta.url))
const SHOWN = 5

/** the fields of one template's pages the reader would refuse, none when it reads whole */
export function strayFieldCheck(t: Template): string[] {
  // only the pages reach the reader (docFromTemplate); the template's own fields are its catalogue's
  const doc = { pages: t.pages } as unknown as Record<string, unknown>
  if (strayField(doc) === undefined) return []
  // the full list only for a template that has one: dropStrays works on a copy
  const paths = dropStrays(structuredClone(doc))
  const lines = paths
    .slice(0, SHOWN)
    .map(
      (path) => `${t.id}.json: unknown field ${path}; another tool's data belongs in "extensions"`,
    )
  if (paths.length > SHOWN)
    lines.push(`${t.id}.json: and ${paths.length - SHOWN} more unknown fields`)
  return lines
}

if (import.meta.main) {
  const ids = process.argv.slice(2)
  const files = ids.length
    ? ids.map((id) => `${id}.json`)
    : readdirSync(TEMPLATES_DIR).filter((f) => f.endsWith('.json'))
  const problems = files.flatMap((f) =>
    strayFieldCheck(JSON.parse(readFileSync(join(TEMPLATES_DIR, f), 'utf8')) as Template),
  )
  for (const line of problems) console.log(line)
  process.exit(problems.length ? 1 : 0)
}
