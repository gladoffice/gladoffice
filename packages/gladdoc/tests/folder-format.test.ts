// SPDX-License-Identifier: Apache-2.0
// What a folder save asks the .gladdoc format (docs/spec/gladdoc.md, Ownership): the entries
// the previous package lists, read with the real reader (owned.test.ts), and whether the
// folder as the save leaves it opens.
import { readFileSync } from 'node:fs'
import { strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { listingOf } from '@gladoffice/platform/package-entries'
import { docxToGladdoc, gladdocFolderFormat, gladdocListedEntries } from '../src/index'

const files = () =>
  docxToGladdoc(
    new Uint8Array(
      readFileSync(new URL('../../../fixtures/docs/01-styles-headings.docx', import.meta.url)),
    ),
  )

describe('the .gladdoc folder format', () => {
  it('a manifest its reader refuses owns nothing', () => {
    for (const manifest of ['[]', '{}', '{"parts":{}}', 'not json'])
      expect(
        gladdocListedEntries(new Map(files()).set('document.json', strToU8(manifest))),
        manifest,
      ).toBeNull()
  })

  it('the folder as a save leaves it opens, and a broken one is refused', async () => {
    const saved = new Map(files()).set('notes.txt', strToU8('mine'))
    expect(await gladdocFolderFormat.refuses(listingOf(saved))).toBeUndefined()
    saved.set('document.json', strToU8('[]'))
    expect(await gladdocFolderFormat.refuses(listingOf(saved))).toMatch(/document\.json/)
  })

  it('no medium is read: only the text entries', async () => {
    const entries = docxToGladdoc(
      new Uint8Array(
        readFileSync(new URL('../../../fixtures/docs/06-images-inline.docx', import.meta.url)),
      ),
    )
    expect([...entries.keys()].some((path) => path.startsWith('media/'))).toBe(true)
    const reads: string[] = []
    const listing = listingOf(entries)
    const recorded = { names: listing.names, read: (p: string) => (reads.push(p), listing.read(p)) }
    expect(await gladdocFolderFormat.listedEntries(recorded)).not.toBeNull()
    expect(await gladdocFolderFormat.refuses(recorded)).toBeUndefined()
    expect(reads.filter((path) => path.startsWith('media/'))).toEqual([])
  })
})
