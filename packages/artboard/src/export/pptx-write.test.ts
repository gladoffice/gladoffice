// SPDX-License-Identifier: Apache-2.0
// A PowerPoint write carries the deck's Info (docs/spec/document-info.md, Editors): a save onto
// the file the deck was opened from clears the Info the deck no longer has.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { writeDocInfo } from '@gladoffice/ooxml-repair/doc-info-write'
import { createDocument } from '../utils/factory'
import { withFontsAndInfo } from './pptx-write'

const plain = new Uint8Array(
  readFileSync(
    new URL('../../../pptx-engine/tests/fixtures/01_standard_business.pptx', import.meta.url),
  ),
)

describe('the Info of a PowerPoint write', () => {
  it('a save onto the file clears the Info a deck no longer has', async () => {
    const opened = await writeDocInfo(plain, 'pptx', { title: 'Q3', company: 'Acme' })
    // the deck as opened, its Info then cleared: the save keeps the file's other parts
    const doc = createDocument({ name: 'Deck', width: 960, height: 540 })
    delete doc.info
    const write = async () => ({ bytes: opened, skipped: 0 })
    const saved = await withFontsAndInfo(write, true)(doc)
    expect(readDocInfo(saved.bytes)).toEqual({})
    // a fresh file has nothing to clear: its bytes are what the writer made
    expect((await withFontsAndInfo(write, false)(doc)).bytes).toBe(opened)
    // a deck with Info writes it, and the same Info changes nothing
    doc.info = { title: 'Q3', company: 'Acme' }
    expect((await withFontsAndInfo(write, true)(doc)).bytes).toBe(opened)
  })
})
