// SPDX-License-Identifier: Apache-2.0
// Page setup over a section with a tracked change: w:sectPrChange holds an older w:sectPr,
// whose closing tag must not end the section's own.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const HELPERS = join(__dirname, '../../docx-engine/tests/helpers/build-docx')

it('page setup and a new section break keep a tracked section change whole', async () => {
  const { buildDocx } = await import(HELPERS)
  const path = join(tempDir(), 'tracked.docx')
  const change =
    '<w:sectPrChange w:id="9" w:author="B"><w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:titlePg/></w:sectPr></w:sectPrChange>'
  const section = `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>${change}</w:sectPr>`
  const paragraph = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`
  const zip = await JSZip.loadAsync(
    await buildDocx({ bodyXml: `${paragraph('One')}${paragraph('Two')}` }),
  )
  const documentXml = await zip.file('word/document.xml')!.async('string')
  const end = documentXml.lastIndexOf('<w:sectPr')
  zip.file('word/document.xml', `${documentXml.slice(0, end)}${section}</w:body></w:document>`)
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }))
  const ops = join(tempDir(), 'ops.json')
  writeFileSync(
    ops,
    JSON.stringify([
      { op: 'insert_section_break', afterBlockIndex: 0, type: 'continuous' },
      { op: 'set_page_setup', section: 0, margins: { top: '2cm' } },
      { op: 'set_page_setup', section: 1, margins: { top: '3cm' } },
    ]),
  )
  const r = await run(['docs', 'apply', path, '--ops', ops, '--json'])
  expect(r.code, r.stdout).toBe(0)
  const saved = await JSZip.loadAsync(readFileSync(path))
  const xml = await saved.file('word/document.xml')!.async('string')
  expect(xml.split(change), xml).toHaveLength(3)
  const live = xml.replaceAll(change, '')
  expect(live).not.toContain('sectPrChange')
  expect(live.match(/<w:sectPr>/g)).toHaveLength(2)
  expect(live.match(/<\/w:sectPr>/g)).toHaveLength(2)
  expect([...live.matchAll(/<w:pgMar w:top="(\d+)"/g)].map((m) => m[1])).toEqual(['1134', '1701'])
  const read = await run(['docs', 'read', path, '--sections', '--json'])
  const { sections } = read.json().detail
  expect(sections.map((s: { titlePg?: boolean }) => !!s.titlePg)).toEqual([false, false])
})
