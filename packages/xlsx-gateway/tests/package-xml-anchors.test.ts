// SPDX-License-Identifier: Apache-2.0
// Guard: the gateway writes workbook.xml, relationships parts and [Content_Types].xml only
// through the span writers (@gladoffice/ooxml-repair/opc, xlsx-workbook-xml.ts), never by
// a literal tag such as `</sheets>` or `</Relationships>`, which a prefixed part does not
// contain (docs/spec/editors/spreadsheet.md, Excel still recalculates).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const FOLDERS = ['gateway', 'glad'].map((name) => join(import.meta.dirname, '..', 'src', name))
/** files that build a whole new package from a template, not edit an existing part */
const TEMPLATES = new Set(['csv-import.ts'])
/** tags of the package's own XML a text anchor would miss in a prefixed part */
const ANCHOR =
  /<\/?(?:sheets|workbook|definedNames|definedName|Relationships|Relationship|Types|Override|Default|pivotCaches|pivotCache|workbookProtection|bookViews|workbookView|calcPr)(?=[\s>/\\[(]|$)/

it('no gateway writer anchors on a literal workbook, relationships or content-types tag', () => {
  const found: string[] = []
  const files = FOLDERS.flatMap((folder) =>
    readdirSync(folder).map((file) => ({ file, path: join(folder, file) })),
  )
  for (const { file, path } of files) {
    if (!file.endsWith('.ts') || TEMPLATES.has(file)) continue
    readFileSync(path, 'utf8')
      .split('\n')
      .forEach((line, index) => {
        const code = line.trim()
        if (code.startsWith('//') || code.startsWith('*') || code.startsWith('/*')) return
        if (ANCHOR.test(code)) found.push(`${file}:${index + 1}: ${code}`)
      })
  }
  expect(found).toEqual([])
})
