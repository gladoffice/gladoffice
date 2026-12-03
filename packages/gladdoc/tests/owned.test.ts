// SPDX-License-Identifier: Apache-2.0
// docs/spec/gladdoc.md, Ownership: the entries a .gladdoc's manifest makes its own, with the
// production codec.
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { docxToGladdoc, gladdocListedEntries, type GladdocFiles } from '../src/index'

const repo = new URL('../../../', import.meta.url)
const docs = readdirSync(new URL('fixtures/docs/', repo))
  .filter((f) => f.endsWith('.docx'))
  .map((f) => `fixtures/docs/${f}`)
const encoded = (f: string) => docxToGladdoc(new Uint8Array(readFileSync(new URL(f, repo))))
const bytes = (s: string) => new TextEncoder().encode(s)

describe('gladdocListedEntries', () => {
  it('owns every entry the encoder writes', () => {
    expect(docs.length).toBeGreaterThan(20)
    const unowned: string[] = []
    for (const f of docs) {
      const files = encoded(f)
      const own = gladdocListedEntries(files)!
      unowned.push(...[...files.keys()].filter((name) => !own.has(name)).map((n) => `${f}: ${n}`))
    }
    expect(unowned).toEqual([])
  })

  it('owns no raw fragment, media file or other manifest the document does not reference', () => {
    const files: GladdocFiles = new Map(encoded('fixtures/docs/06-images-inline.docx'))
    // a media file the document references is its own
    const own = gladdocListedEntries(files)!
    expect([...own].some((n) => n.startsWith('media/'))).toBe(true)
    files.set('raw/0123456789abcdef.xml', bytes('<w:p/>\n'))
    files.set('media/0123456789abcdef.png', bytes('x'))
    files.set('workbook.json', bytes('{}\n'))
    files.set('notes.txt', bytes('mine'))
    const after = gladdocListedEntries(files)!
    for (const name of [
      'raw/0123456789abcdef.xml',
      'media/0123456789abcdef.png',
      'workbook.json',
      'notes.txt',
    ])
      expect(after.has(name), name).toBe(false)
  })

  it('owns only what the decoder reads of a part: a set part its folder, never a file field', () => {
    const files: GladdocFiles = new Map(encoded('fixtures/docs/02-lists.docx'))
    const doc = JSON.parse(new TextDecoder().decode(files.get('document.json')!)) as {
      parts: { kind: string; file?: string }[]
    }
    const set = doc.parts.find((p) => p.kind === 'set')!
    set.file = 'workbook.json'
    files.set('document.json', bytes(`${JSON.stringify(doc, null, 2)}\n`))
    files.set('workbook.json', bytes('{}\n'))
    const own = gladdocListedEntries(files)!
    expect(own.has('document.json')).toBe(true)
    expect(own.has('workbook.json')).toBe(false)
  })

  it('a document.json its reader refuses, or another package, owns nothing', () => {
    const files: GladdocFiles = new Map(encoded('fixtures/docs/02-lists.docx'))
    expect(gladdocListedEntries(new Map(files).set('document.json', bytes('{}')))).toBe(null)
    expect(
      gladdocListedEntries(
        new Map(files).set('mimetype', bytes('application/vnd.gladoffice.spreadsheet+zip')),
      ),
    ).toBe(null)
  })
})
