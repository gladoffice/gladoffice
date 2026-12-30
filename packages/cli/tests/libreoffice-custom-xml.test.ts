// SPDX-License-Identifier: Apache-2.0
// LibreOffice names custom XML from the package root as `../customXml/item1.xml`
// (docs/spec/editors/spreadsheet.md, Relationships): a save keeps it, in every Office format.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { deckAs, run, tempDir } from './helpers'

const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const parts = (path: string) => unzipSync(new Uint8Array(readFileSync(path)))

/** the file with a custom XML part, named as LibreOffice names it */
function asLibreOffice(path: string): string {
  const zip = parts(path)
  const rels = strFromU8(zip['_rels/.rels']!)
  zip['_rels/.rels'] = strToU8(
    rels.replace(
      '</Relationships>',
      `<Relationship Id="rId77" Type="${OFFICE}/customXml" Target="../customXml/item1.xml"/></Relationships>`,
    ),
  )
  zip['customXml/item1.xml'] = strToU8('<note xmlns="urn:test">kept</note>')
  writeFileSync(path, zipSync(zip))
  return path
}

async function made(type: 'docx' | 'xlsx', source: string, text: string): Promise<string> {
  const dir = tempDir()
  writeFileSync(join(dir, source), text)
  const out = join(dir, `made.${type}`)
  const r = await run(['create', '--type', type, '--from', join(dir, source), '--out', out])
  expect(r.code, r.stderr).toBe(0)
  return out
}

it.each([
  [
    'sheet',
    () => made('xlsx', 'a.json', '[["Pen",1]]'),
    { op: 'formatRange', range: 'A1', format: { bold: true } },
  ],
  [
    'docs',
    () => made('docx', 'a.md', '# Title\n\nFirst\n'),
    { op: 'insertContent', html: '<p>Second</p>', afterBlockIndex: 1 },
  ],
  [
    'slides',
    async () => deckAs('pptx', tempDir()),
    { op: 'setTransition', target: { slide: 1 }, kind: 'push' },
  ],
])('%s apply keeps the custom XML LibreOffice names above the root', async (kind, file, op) => {
  const path = asLibreOffice(await file())
  const before = parts(path)
  const ops = join(tempDir(), 'ops.json')
  writeFileSync(ops, JSON.stringify([op]))
  const r = await run([kind, 'apply', path, '--ops', ops, '--json'])
  expect(r.code, r.stdout + r.stderr).toBe(0)
  const after = parts(path)
  expect(after).not.toEqual(before)
  expect(strFromU8(after['customXml/item1.xml']!)).toBe('<note xmlns="urn:test">kept</note>')
  expect(strFromU8(after['_rels/.rels']!)).toContain('Target="../customXml/item1.xml"')
})
