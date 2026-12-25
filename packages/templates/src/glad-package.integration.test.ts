// SPDX-License-Identifier: MIT
// read(write(doc)) equals doc for templates of every kind (docs/spec/editors/design.md,
// The .glad file): a few hundred templates, every category among them, made into the
// document the editor holds after opening and saved as a package. Library pictures stand
// in as small data URLs, one per picture name, so media move to `media/` and are shared.
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { docFromTemplate } from '@gladoffice/artboard/utils/factory'
import { parseGladOfficeFile, serializeDoc } from '@gladoffice/artboard/export/gladoffice-file'
import { readGlad, writeGlad } from '@gladoffice/artboard/export/glad-package'
import { newNotes } from '@gladoffice/artboard/export/glad-files'
import type { Template } from '@gladoffice/artboard/types'

const here = dirname(fileURLToPath(import.meta.url))
const templatesDir = join(here, '..', 'templates')
const files = readdirSync(templatesDir)
  .filter((f) => f.endsWith('.json'))
  .sort()

/** every 40th template, and the first of each category */
function sample(): Template[] {
  const picked: Template[] = []
  const categories = new Set<string>()
  files.forEach((file, index) => {
    const template = JSON.parse(readFileSync(join(templatesDir, file), 'utf8')) as Template
    if (index % 40 === 0 || !categories.has(template.category)) picked.push(template)
    categories.add(template.category)
  })
  return picked
}

/** an `asset:` picture as a small data URL of its own */
const pictures = (text: string) =>
  text.replace(
    /"asset:([^"]+)"/g,
    (_, name: string) => `"data:image/webp;base64,${btoa(`RIFF-${name}`)}"`,
  )

describe('.glad packages of templates', () => {
  const templates = sample()

  it('samples every kind', () => {
    expect(templates.length).toBeGreaterThan(250)
    const kinds = new Set(templates.map((t) => docFromTemplate(t).kind ?? 'design'))
    for (const kind of ['deck', 'site', 'app', 'design', 'video']) expect(kinds).toContain(kind)
  })

  it.each(templates.map((t) => [t.id, t] as [string, Template]))(
    'read(write(doc)) equals doc for templates of every kind: %s',
    async (_id, template) => {
      const doc = docFromTemplate(JSON.parse(pictures(JSON.stringify(template))) as Template)
      const opened = parseGladOfficeFile(serializeDoc(doc))
      // and a file GladOffice wrote has nothing the reader resets (gladoffice design check)
      const notes = newNotes()
      expect(await readGlad(await writeGlad(opened, undefined, notes), notes)).toEqual(opened)
      expect(notes.resets).toEqual([])
    },
  )
})
