// SPDX-License-Identifier: MIT
// A template's continuous stage as the reader keeps it (docs/spec/slides-stage.md, 4.1): every
// stage, its library models read from disk as the editor embeds them, must come through
// `sanitizeStage` unchanged, its stops a deck's pages or a website page's sections. Prints one
// line per problem and exits 1 when there is one.
// usage: bun tools/stage-check.ts [ids...]
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { sanitizeStage, stageStopIds } from '@gladoffice/artboard/stage/sanitize'
import type { ArtboardDocument, Page, Template } from '@gladoffice/artboard/types'
import { inlineModelsFromDisk } from '../scripts/model-sources.mjs'

const TEMPLATES_DIR = fileURLToPath(new URL('../templates', import.meta.url))

/** the problems of one template's stages, none when it has none */
export function stageCheck(raw: Template): string[] {
  const out: string[] = []
  // its library models as the editor embeds them when the template opens (4.1)
  const { template: t, missing } = inlineModelsFromDisk(raw)
  for (const id of missing)
    out.push(`${raw.id}.json: model:${id} is not in the fetched model library`)
  const check = (stage: unknown, holder: ArtboardDocument | Page, where: string) => {
    const kept = sanitizeStage(stage, stageStopIds(holder))
    if (!isDeepStrictEqual(kept, stage))
      out.push(`${t.id}.json: ${where}: the reader would change it (sanitizeStage)`)
  }
  if (t.stage) check(t.stage, t as unknown as ArtboardDocument, 'stage')
  for (const page of t.pages) if (page.stage) check(page.stage, page, `page ${page.id}: stage`)
  return out
}

if (import.meta.main) {
  const ids = process.argv.slice(2)
  const files = ids.length
    ? ids.map((id) => `${id}.json`)
    : readdirSync(TEMPLATES_DIR).filter((f) => f.endsWith('.json'))
  const problems = files.flatMap((f) => {
    const text = readFileSync(join(TEMPLATES_DIR, f), 'utf8')
    // most templates have no stage: skip parsing them
    return text.includes('"stage"') ? stageCheck(JSON.parse(text) as Template) : []
  })
  for (const line of problems) console.log(line)
  process.exit(problems.length ? 1 : 0)
}
