// SPDX-License-Identifier: Apache-2.0
// Document properties › Info of a deck (docs/spec/document-info.md, Editors): read from a
// PowerPoint file into the document; a save onto the file keeps it, and the PowerPoint write
// (the artboard's toPptx) writes the document's Info.
import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { writeDocInfo } from '@gladoffice/ooxml-repair/doc-info-write'
import { importPptx, savePptxOnto, type PptxBase } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')
const INFO = {
  title: 'Quarterly review',
  description: 'Draft',
  keywords: ['sales', 'q3'],
  authors: [{ name: 'Ann Lee' }, { name: 'Bo Chen' }],
  language: ['en-GB'],
  company: 'Acme',
}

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
    const { company: _, ...rest } = changed
    expect(readDocInfo(written)).toEqual(rest)
    expect((await importPptx(written)).doc.info).toEqual(readDocInfo(written))

    // what PowerPoint cannot hold (roles, a license, further languages) is not written
    const rich = {
      ...INFO,
      authors: [{ name: 'Ann Lee', role: 'editor' }],
      license: 'CC-BY-4.0',
      language: ['de', 'en'],
    }
    const flat = await writeDocInfo(saved, 'pptx', rich)
    expect((await importPptx(flat)).doc.info).toEqual({
      ...INFO,
      authors: [{ name: 'Ann Lee' }],
      language: ['de'],
    })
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

describe('what the file tells of its content as last saved', () => {
  it('a changed save drops the old thumbnail and slide titles, an unchanged one keeps every part', async () => {
    const original = new Uint8Array(
      readFileSync(resolve(repo, 'packages/ooxml-repair/tests/fixtures/old-content.pptx')),
    )
    const old = (bytes: Uint8Array) =>
      Object.entries(unzipSync(bytes))
        .filter(([, b]) => Buffer.from(b).includes('OLD-'))
        .map(([name]) => name)
        .sort()
    const { doc, source } = await importPptx(original)
    const base: PptxBase = { bytes: original, source, snapshot: structuredClone(doc) }
    const same = await savePptxOnto(doc, base)
    expect(old(same.bytes)).toEqual(['docProps/app.xml', 'docProps/thumbnail.jpeg'])
    const kept = unzipSync(same.bytes)
    for (const [name, bytes] of Object.entries(unzipSync(original)))
      expect(Buffer.compare(kept[name]!, bytes), name).toBe(0)

    const edited = { ...doc, pages: doc.pages.slice(1) }
    const saved = await savePptxOnto(edited, base)
    expect(old(saved.bytes)).toEqual([])
    expect(readDocInfo(saved.bytes)).toEqual(readDocInfo(original))
    // a second save, with nothing changed since the first, does not bring them back
    const again = await savePptxOnto(edited, {
      bytes: saved.bytes,
      source: saved.source,
      snapshot: structuredClone(edited),
    })
    expect(old(again.bytes)).toEqual([])
  })
})
