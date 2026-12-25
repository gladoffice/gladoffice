// SPDX-License-Identifier: Apache-2.0
// A save reads every kept shape back with its slide's layout, master and theme
// (docs/spec/pptx-mapping.md, A changed shape keeps its own XML, Read back).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { XMLParser } from 'fast-xml-parser'
import { openPptx } from '@gladoffice/pptx-engine'
import { expect, it, vi } from 'vitest'
import { importPptx, savePptxOnto } from '../src/index'

const DECK = resolve(import.meta.dirname, '../../../fixtures/slides/03-shapes-fills-lines.pptx')

it('a save after every shape changed parses the master and the theme once', async () => {
  const bytes = new Uint8Array(readFileSync(DECK))
  const { doc, source } = await importPptx(bytes)
  const snapshot = structuredClone(doc)
  let changed = 0
  for (const el of doc.pages.flatMap((p) => p.elements))
    if (el.type === 'shape' && !el.master && !el.locked) {
      el.x += 10
      el.opacity = 0.5
      changed++
    }
  expect(changed).toBeGreaterThan(10)
  const { archive } = await openPptx(bytes)
  const parts = ['ppt/slideMasters/slideMaster1.xml', 'ppt/theme/theme1.xml']
  const parse = vi.spyOn(XMLParser.prototype, 'parse')
  await savePptxOnto(doc, { bytes, source, snapshot })
  // a first parse, and a second whose tree is kept
  for (const part of parts)
    expect(parse.mock.calls.filter(([xml]) => xml === archive.readText(part)).length, part).toBe(2)
  parse.mockRestore()
})
