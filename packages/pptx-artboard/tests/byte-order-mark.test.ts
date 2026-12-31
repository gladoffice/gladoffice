// SPDX-License-Identifier: Apache-2.0
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { createDocument, createShape } from '@gladoffice/artboard/model'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto } from '../src/index'

it('a deck whose parts start with a byte order mark opens and saves', async () => {
  const made = createDocument({ width: 960, height: 540 })
  made.pages[0]!.elements = [
    createShape({ shapeId: 'rect', x: 100, y: 100, width: 100, height: 100 }),
  ]
  const zip = unzipSync((await exportPptx(made)).bytes)
  for (const name of Object.keys(zip))
    if (/\.(?:xml|rels)$/.test(name)) zip[name] = strToU8(`\uFEFF${strFromU8(zip[name]!)}`)
  const bytes = zipSync(zip)
  const { doc, source } = await importPptx(bytes)
  const snapshot = structuredClone(doc)
  doc.pages[0]!.elements[0]!.x = 300
  const saved = await savePptxOnto(doc, { bytes, source, snapshot })
  if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
  expect((await importPptx(saved.bytes)).doc.pages[0]!.elements[0]!.x).toBe(300)
})
