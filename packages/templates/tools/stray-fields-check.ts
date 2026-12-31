// SPDX-License-Identifier: MIT
// A template's pages as the reader keeps them (docs/spec/editors/design.md, The .glad file,
// Strict fields): the pages and elements of a template hold only the fields the model knows,
// or the reader refuses the design made from it. Asks the reader's own `strayField`, as
// `checkDesign` does for a saved design, and prints one line per field (the first five of a
// template, then a count). A value the format does not have (Resets are named) is a problem too:
// the first save would drop it and tell the person so. Exits 1 when there is one.
// usage: bun tools/stray-fields-check.ts [ids...]
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dropStrays, strayField } from '@gladoffice/artboard/export/glad-strict'
import { parseGladModel } from '@gladoffice/artboard/export/gladoffice-file'
import { docFromTemplate, normalizeText } from '@gladoffice/artboard/model'
import type { Template } from '@gladoffice/artboard/types'
import { forEachDocumentElement } from '@gladoffice/artboard/utils/pages'
import { forEachModelSource, modelRefId } from '../scripts/model-sources.mjs'
import { forEachPictureSource } from '../scripts/picture-sources.mjs'

const TEMPLATES_DIR =
  process.env.TEMPLATES_DIR ?? fileURLToPath(new URL('../templates', import.meta.url))
const SHOWN = 5

/** the fields of one template's pages the reader would refuse, none when it reads whole */
export function strayFieldCheck(t: Template): string[] {
  // only the pages reach the reader (docFromTemplate); the template's own fields are its catalogue's
  const doc = { pages: t.pages } as unknown as Record<string, unknown>
  if (strayField(doc) === undefined) return []
  // the full list only for a template that has one: dropStrays works on a copy
  const paths = dropStrays(structuredClone(doc))
  return shortList(
    t,
    paths.map((path) => `unknown field ${path}; another tool's data belongs in "extensions"`),
    'unknown fields',
  )
}

/** the values of a design made from the template that its first save would leave out or reset */
export function droppedValueCheck(t: Template): string[] {
  const doc = docFromTemplate(t)
  // a save tidies the texts first (glad-codec.ts): a run's weight equal to its text's is no loss
  forEachDocumentElement(doc, (el) => el.type === 'text' && normalizeText(el))
  // the pictures and models a template names are embedded when it opens
  forEachPictureSource(doc, ({ holder }) => {
    if (holder.src.startsWith('asset:')) holder.src = 'data:image/png;base64,'
  })
  forEachModelSource(doc, ({ holder }) => {
    if (modelRefId(holder.src) !== undefined) holder.src = 'data:model/gltf-binary;base64,'
  })
  const resets: string[] = []
  try {
    parseGladModel(doc, { notes: { resets } })
  } catch (error) {
    resets.push((error as Error).message)
  }
  return shortList(
    t,
    resets.map((reset) => `${reset} by the reader`),
    'dropped values',
  )
}

const shortList = (t: Template, problems: string[], what: string) => [
  ...problems.slice(0, SHOWN).map((problem) => `${t.id}.json: ${problem}`),
  ...(problems.length > SHOWN ? [`${t.id}.json: and ${problems.length - SHOWN} more ${what}`] : []),
]

if (import.meta.main) {
  const ids = process.argv.slice(2)
  const files = ids.length
    ? ids.map((id) => `${id}.json`)
    : readdirSync(TEMPLATES_DIR).filter((f) => f.endsWith('.json'))
  const problems = files.flatMap((f) => {
    const t = JSON.parse(readFileSync(join(TEMPLATES_DIR, f), 'utf8')) as Template
    const strays = strayFieldCheck(t)
    // the reader refuses a design with an unknown field before it looks at the values
    return strays.length ? strays : droppedValueCheck(t)
  })
  for (const line of problems) console.log(line)
  process.exit(problems.length ? 1 : 0)
}
