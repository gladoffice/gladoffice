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
const TEMPLATES = new Set(['csv-import.ts', 'csv-import-xlsx.ts'])
/** upstream's own files: for features GladOffice does not offer, except the copy of a sheet,
 *  whose parts PackageEditor hands over in the canonical spelling */
const UPSTREAM = new Set([
  'xlsx-connections.ts',
  'xlsx-external-links.ts',
  'xlsx-redaction.ts',
  'xlsx-sheet-clone.ts',
  'xlsx-slicer.ts',
  'xlsx-table-edit.ts',
  'xlsx-threaded-comments.ts',
])
/** upstream's functions that only those call, or nothing since ours replaced their callers */
const UNUSED =
  /^export function (?:appendDefinedNames|definedNamesUseToken|renameSheetReferencesInDefinedNames)\b[\s\S]*?^}\n/gm
/** tags of the package's own XML a text anchor would miss in a prefixed part */
const ANCHOR =
  /<\/?(?:sheets|workbook|definedNames|definedName|Relationships|Relationship|Types|Override|Default|pivotCaches|pivotCache|workbookProtection|bookViews|workbookView|calcPr)(?=[\s>/\\[(]|$)/

it('no gateway writer anchors on a literal workbook, relationships or content-types tag', () => {
  const found: string[] = []
  const files = FOLDERS.flatMap((folder) =>
    readdirSync(folder).map((file) => ({ file, path: join(folder, file) })),
  )
  for (const { file, path } of files) {
    if (!file.endsWith('.ts') || TEMPLATES.has(file) || UPSTREAM.has(file)) continue
    readFileSync(path, 'utf8')
      .replace(UNUSED, '')
      // the text of an upstream function whose first line hands the call to ours never runs
      .replace(/^(?:export )?(?:async )?function [\s\S]*?^}\n/gm, (text) =>
        /\{\n {2}if \(GLAD\)/.test(text) ? '' : text,
      )
      // nor what stands after a hook that returns, or in the other branch of one
      .replace(
        /^ {2}if \(GLAD\)(?: return|\n {4}return| \{\n(?: {4}.*\n)*? {4}return)[\s\S]*?^}\n/gm,
        '',
      )
      .replace(/^ {2}\} else if [\s\S]*?^ {2}\}\n/gm, (text, at: number, live: string) =>
        /^ {2}if \(GLAD\) \{\n(?: {4}.*\n)*$/m.test(live.slice(0, at).slice(-400)) ? '' : text,
      )
      // nor does a constant that only such functions use; EMPTY_RELS is a new part's whole text
      .replace(/^const (\w+) =[\s\S]*?\n(?=\n)/gm, (text, name: string, _at, live: string) =>
        name === 'EMPTY_RELS' || live.split(name).length === 2 ? '' : text,
      )
      .split('\n')
      .forEach((line, index) => {
        const code = line.trim()
        if (code.startsWith('//') || code.startsWith('*') || code.startsWith('/*')) return
        if (ANCHOR.test(code)) found.push(`${file}:${index + 1}: ${code}`)
      })
  }
  expect(found).toEqual([])
})
