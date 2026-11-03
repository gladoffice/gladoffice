// SPDX-License-Identifier: Apache-2.0
// The Office test corpus (fixtures/slides, docs/spec/architecture.md → Office test corpora)
// through the PowerPoint import and both save paths, with the Office compatibility repair as
// the last step, as packages/artboard/src/island.ts runs them: saved onto the original with
// no edit, every part keeps its bytes; saved onto the original after every element moves by
// 1 px, and exported as a new deck, the package passes the ISO/IEC 29500 Transitional schema
// check (tools/ooxml-validate; skips without xmllint).
import fs from 'node:fs'
import path from 'node:path'
import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { repairPackage } from '../../ooxml-repair/src/index'
import { validateOoxml, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto } from '../src/index'

const FIXTURES = path.join(import.meta.dirname, '../../../fixtures/slides')
const files = fs
  .readdirSync(FIXTURES)
  .filter((f) => f.endsWith('.pptx'))
  .sort()
  .map((f) => [f, path.join(FIXTURES, f)])

const same = (a: Uint8Array | undefined, b: Uint8Array | undefined) =>
  !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i])

describe.each(files)('%s', (_name, file) => {
  const bytes = new Uint8Array(fs.readFileSync(file))

  it('imports and saves unedited onto the original with every part unchanged', async () => {
    const { doc, source } = await importPptx(bytes)
    expect(doc.pages.length).toBeGreaterThan(0)
    const saved = await savePptxOnto(doc, { bytes, source, snapshot: structuredClone(doc) })
    const before = unzipSync(bytes)
    const after = unzipSync(await repairPackage(saved.bytes, 'pptx'))
    // a folder entry of the zip (the generator's zip has them) is not a part
    const changed = Object.keys({ ...before, ...after }).filter(
      (name) => !name.endsWith('/') && !same(before[name], after[name]),
    )
    expect(changed).toEqual([])
  })

  it.skipIf(!xmllintAvailable())(
    'a deck saved after every element moves by 1 px passes the Office schema check',
    async () => {
      const { doc, source } = await importPptx(bytes)
      const snapshot = structuredClone(doc)
      for (const page of doc.pages)
        for (const el of page.elements) {
          el.x += 1
          el.y += 1
        }
      const saved = await savePptxOnto(doc, { bytes, source, snapshot })
      expect(await validateOoxml(await repairPackage(saved.bytes, 'pptx'))).toEqual([])
    },
    60_000,
  )

  it.skipIf(!xmllintAvailable())(
    'the deck exported as a new pptx passes the Office schema check',
    async () => {
      const { doc } = await importPptx(bytes)
      const exported = await exportPptx(doc)
      expect(await validateOoxml(await repairPackage(exported.bytes, 'pptx'))).toEqual([])
    },
    60_000,
  )
})
