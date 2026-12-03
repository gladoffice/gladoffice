// SPDX-License-Identifier: Apache-2.0
// What a folder save asks the .gladdoc format (docs/spec/gladdoc.md, Ownership): the entries
// the previous package lists, read with the real reader (owned.test.ts), and whether the
// folder as the save leaves it opens.
import { readFileSync } from 'node:fs'
import { strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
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
    expect(await gladdocFolderFormat.refuses(saved)).toBeUndefined()
    saved.set('document.json', strToU8('[]'))
    expect(await gladdocFolderFormat.refuses(saved)).toMatch(/document\.json/)
  })
})
