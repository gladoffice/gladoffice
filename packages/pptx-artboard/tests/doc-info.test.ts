// SPDX-License-Identifier: Apache-2.0
// Document properties › Info of a deck (docs/spec/document-info.md, Editors): read from a
// PowerPoint file into the document; a save onto the file keeps it, and the PowerPoint write
// (the artboard's toPptx) writes the document's Info.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { writeDocInfo } from '@gladoffice/ooxml-repair/doc-info-write'
import { importPptx, savePptxOnto, type PptxBase } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')
const INFO = { title: 'Quarterly review', author: 'Ann Lee', comments: 'Draft', company: 'Acme' }

describe('deck Info', () => {
  it("a deck's Info is read from PowerPoint and written back", async () => {
    const plain = new Uint8Array(
      readFileSync(resolve(repo, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')),
    )
    const original = await writeDocInfo(plain, 'pptx', INFO)
    const { doc, source } = await importPptx(original)
    expect(doc.info).toEqual(INFO)

    // a save onto the file keeps its properties, so writing the same Info changes nothing
    const base: PptxBase = { bytes: original, source, snapshot: structuredClone(doc) }
    const saved = (await savePptxOnto(doc, base)).bytes
    expect(readDocInfo(saved)).toEqual(INFO)
    expect(await writeDocInfo(saved, 'pptx', doc.info!)).toBe(saved)

    // a changed Info is written
    const changed = { ...INFO, title: 'Annual review', company: '' }
    const written = await writeDocInfo(saved, 'pptx', changed)
    expect(readDocInfo(written)).toEqual({
      title: 'Annual review',
      author: 'Ann Lee',
      comments: 'Draft',
    })
    expect((await importPptx(written)).doc.info).toEqual(readDocInfo(written))
  })

  it('a deck without properties has no Info', async () => {
    const { doc } = await importPptx(
      await writeDocInfo(
        new Uint8Array(
          readFileSync(
            resolve(repo, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx'),
          ),
        ),
        'pptx',
        {},
      ),
    )
    expect(doc.info).toBeUndefined()
  })
})
