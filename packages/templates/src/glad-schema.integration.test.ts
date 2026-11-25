// SPDX-License-Identifier: MIT
// The JSON Schema accepts every file GladOffice writes (docs/spec/editors/design.md, The
// .glad file, The published JSON Schema): the templates of glad-package.integration.test.ts,
// made into the document the editor holds after opening and saved as a package, each JSON
// file checked against the published schema with its optional fields' types and ranges.
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import { docFromTemplate } from '@gladoffice/artboard/utils/factory'
import { parseGladOfficeFile, serializeDoc } from '@gladoffice/artboard/export/gladoffice-file'
import { writeGlad } from '@gladoffice/artboard/export/glad-package'
import { gladSchema } from '@gladoffice/artboard/export/glad-schema'
import type { Template } from '@gladoffice/artboard/types'

const here = dirname(fileURLToPath(import.meta.url))
const templatesDir = join(here, '..', 'templates')
const files = readdirSync(templatesDir)
  .filter((f) => f.endsWith('.json'))
  .sort()

/** every 40th template, and the first of each category (as glad-package.integration.test.ts) */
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

const ID = 'https://gladoffice.com/schema/glad.json'
const ajv = new Ajv2020({ strict: true, allowUnionTypes: true })
ajv.addSchema(gladSchema(ID))
const root = ajv.getSchema(ID)!
const page = ajv.compile({ $ref: `${ID}#/$defs/page` })

describe('.glad JSON Schema and templates', () => {
  const templates = sample()

  it.each(templates.map((t) => [t.id, t] as [string, Template]))(
    'the JSON Schema accepts every file GladOffice writes: %s',
    async (_id, template) => {
      const doc = docFromTemplate(JSON.parse(pictures(JSON.stringify(template))) as Template)
      const opened = parseGladOfficeFile(serializeDoc(doc))
      const entries = unzipSync(await writeGlad(opened))
      const checked: string[] = []
      for (const [path, data] of Object.entries(entries)) {
        if (!path.endsWith('.json')) continue
        const validate = path === 'document.json' ? root : page
        const ok = validate(JSON.parse(strFromU8(data)))
        expect(ok, `${path}: ${ajv.errorsText(validate.errors)}`).toBe(true)
        checked.push(path)
      }
      expect(checked).toContain('document.json')
      expect(checked.length).toBeGreaterThan(1)
    },
  )
})
