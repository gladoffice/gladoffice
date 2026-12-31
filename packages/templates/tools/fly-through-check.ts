// SPDX-License-Identifier: MIT
// A template's fly-through as the reader keeps it (docs/spec/fly-through.md, 4.1 and 12.1): every
// fly-through, its library models read from disk as the editor embeds them, must come through
// `sanitizeFlyThrough` unchanged, its stops a deck's pages or a website page's sections. Prints one
// line per problem and exits 1 when there is one.
// usage: bun tools/fly-through-check.ts [ids...]
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { sanitizeFlyThrough, flyThroughStopIds } from '@gladoffice/artboard/fly-through/sanitize'
import { misfitLayers } from '@gladoffice/artboard/fly-through/layers/fit'
import type { ArtboardDocument, Page, Template } from '@gladoffice/artboard/types'
import { inlineModelsFromDisk } from '../scripts/model-sources.mjs'

const TEMPLATES_DIR =
  process.env.TEMPLATES_DIR ?? fileURLToPath(new URL('../templates', import.meta.url))

/** the problems of one template's fly-throughs, none when it has none */
export function flyThroughCheck(raw: Template): string[] {
  const out: string[] = []
  // its library models as the editor embeds them when the template opens (4.1)
  const { template: t, missing } = inlineModelsFromDisk(raw)
  for (const id of missing)
    out.push(`${raw.id}.json: model:${id} is not in the fetched model library`)
  const check = (flyThrough: unknown, holder: ArtboardDocument | Page, where: string) => {
    const kept = sanitizeFlyThrough(flyThrough, flyThroughStopIds(holder))
    if (!isDeepStrictEqual(kept, flyThrough))
      out.push(`${t.id}.json: ${where}: the reader would change it (sanitizeFlyThrough)`)
    // a road takes sky layers only, a 3D model standing ones (12.1)
    const kind = (flyThrough as { kind: string }).kind
    for (const i of misfitLayers(flyThrough as { kind: string }))
      out.push(`${t.id}.json: ${where}: layer ${i + 1} does not fit a ${kind} (12.1)`)
  }
  if (t.flyThrough) check(t.flyThrough, t as unknown as ArtboardDocument, 'flyThrough')
  for (const page of t.pages)
    if (page.flyThrough) check(page.flyThrough, page, `page ${page.id}: fly-through`)
  return out
}

if (import.meta.main) {
  const ids = process.argv.slice(2)
  const files = ids.length
    ? ids.map((id) => `${id}.json`)
    : readdirSync(TEMPLATES_DIR).filter((f) => f.endsWith('.json'))
  const problems = files.flatMap((f) => {
    const text = readFileSync(join(TEMPLATES_DIR, f), 'utf8')
    // most templates have no fly-through: skip parsing them
    return text.includes('"flyThrough"') ? flyThroughCheck(JSON.parse(text) as Template) : []
  })
  for (const line of problems) console.log(line)
  process.exit(problems.length ? 1 : 0)
}
